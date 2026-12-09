// The Activity page and a record's History print when each change happened: a day heading and a
// clock time, both in the viewer's time zone (the `tz` cookie), so the two can never disagree.
import type { ActivityItem } from "@core/domain";
import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ClockTime } from "@/components/app/clock-time";
import { parseTimeZone, timeZoneCookie } from "@/lib/time-zone";
import { clockTime, dateTimeText, dayLabel, groupByDay, zonedDay } from "@/lib/view-utils/dates";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const { ActivityList } = await import("@/components/app/activity-list");
const { TimeZoneSync } = await import("@/components/app/time-zone-sync");

const now = new Date("2026-12-07T20:00:00Z");
const item = (id: string, createdAt: string, title = `Record ${id}`): ActivityItem => ({
  id,
  recordId: `rec-${id}`,
  packType: "recipes",
  title,
  operation: "create",
  actor: "user",
  actorDetail: null,
  changedFields: [],
  approvedVia: null,
  createdAt: new Date(createdAt),
});

describe("time zone helpers", () => {
  it("resolves an instant to the viewer's calendar day and clock time", () => {
    const d = new Date("2026-12-05T02:30:00Z");
    expect(zonedDay(d, "UTC")).toBe("2026-12-05");
    expect(zonedDay(d, "America/Los_Angeles")).toBe("2026-12-04");
    expect(zonedDay(d, "Asia/Tokyo")).toBe("2026-12-05");
    expect(clockTime(d, "America/Los_Angeles")).toBe("6:30 PM");
    expect(clockTime(d, "Asia/Tokyo")).toBe("11:30 AM");
    expect(dateTimeText(d, "America/Los_Angeles", now)).toBe("Dec 4, 6:30 PM");
    expect(dateTimeText(new Date("2025-03-01T12:00:00Z"), "UTC", now)).toBe("Mar 1, 2025, 12:00 PM");
  });

  it("labels days relative to today", () => {
    expect(dayLabel("2026-12-07", "2026-12-07")).toBe("Today");
    expect(dayLabel("2026-12-06", "2026-12-07")).toBe("Yesterday");
    expect(dayLabel("2026-12-03", "2026-12-07")).toBe("Thursday, Dec 3");
    expect(dayLabel("2026-11-12", "2026-12-07")).toBe("Nov 12");
    expect(dayLabel("2025-11-12", "2026-12-07")).toBe("Nov 12, 2025");
  });

  it("groups by the day in the given zone, not the UTC day", () => {
    // 02:30 UTC on Dec 7 is still Dec 6 in Los Angeles; 19:00 UTC is Dec 7 in both.
    const items = [item("a", "2026-12-07T19:00:00Z"), item("b", "2026-12-07T02:30:00Z")];
    expect(groupByDay(items, now, "UTC").map((g) => [g.label, g.items.length])).toEqual([["Today", 2]]);
    expect(groupByDay(items, now, "America/Los_Angeles").map((g) => [g.label, g.items.length])).toEqual([
      ["Today", 1],
      ["Yesterday", 1],
    ]);
  });

  it("accepts only real IANA zone names from the cookie", () => {
    expect(parseTimeZone("Europe/Madrid")).toBe("Europe/Madrid");
    expect(parseTimeZone("America%2FLos_Angeles")).toBe("America/Los_Angeles");
    expect(parseTimeZone("Not/AZone")).toBe("UTC");
    expect(parseTimeZone("<script>")).toBe("UTC");
    expect(parseTimeZone(undefined)).toBe("UTC");
    expect(parseTimeZone("%E0%A4%A")).toBe("UTC");
    expect(timeZoneCookie("America/Los_Angeles")).toContain("tz=America%2FLos_Angeles; Path=/");
  });
});

describe("ActivityList byDay", () => {
  it("shows a clock time on every row, today's and older, under headings in the same zone", () => {
    const items = [
      item("a", "2026-12-07T19:00:00Z", "Pad Thai"),
      item("b", "2026-12-07T02:30:00Z", "Dal"),
      item("c", "2026-11-20T15:05:00Z", "Oats"),
    ];
    render(<ActivityList items={items} packs={{}} byDay timeZone="America/Los_Angeles" now={now} />);

    const day = (name: string) => screen.getByRole("region", { name });
    expect(within(day("Today")).getByText("11:00 AM")).toBeInTheDocument();
    expect(within(day("Today")).getByText("Pad Thai")).toBeInTheDocument();
    expect(within(day("Yesterday")).getByText("6:30 PM")).toBeInTheDocument();
    expect(within(day("Nov 20")).getByText("7:05 AM")).toBeInTheDocument();

    // Every row has one <time>, with the exact instant and a tooltip naming the zone.
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    for (const row of rows) expect(row.querySelectorAll("time")).toHaveLength(1);
    const time = within(day("Yesterday")).getByText("6:30 PM");
    expect(time).toHaveAttribute("datetime", "2026-12-07T02:30:00.000Z");
    expect(time.getAttribute("title")).toMatch(/^December 6, 2026 at 6:30 PM (PST|GMT-8)$/);
  });

  it("the flat list (Home) keeps each row's age", () => {
    render(<ActivityList items={[item("a", "2026-12-07T19:00:00Z")]} packs={{}} now={now} />);
    expect(screen.getByRole("listitem").querySelectorAll("time")).toHaveLength(1);
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
  });

  it("ClockTime with a date (History rows)", () => {
    render(<ClockTime value="2026-12-03T22:54:00Z" timeZone="Europe/Madrid" withDate now={now} />);
    expect(screen.getByText("Dec 3, 11:54 PM")).toHaveAttribute("datetime", "2026-12-03T22:54:00.000Z");
  });
});

describe("TimeZoneSync", () => {
  const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
  beforeEach(() => {
    vi.clearAllMocks();
    // biome-ignore lint/suspicious/noDocumentCookie: test reset
    document.cookie = "tz=; Max-Age=0; Path=/";
  });

  it("writes the browser's zone to the cookie and refreshes once when the server had another", () => {
    render(<TimeZoneSync serverTimeZone={local === "Pacific/Fiji" ? "UTC" : "Pacific/Fiji"} />);
    expect(document.cookie).toContain(`tz=${encodeURIComponent(local)}`);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("does nothing when the server already rendered in the browser's zone", () => {
    render(<TimeZoneSync serverTimeZone={parseTimeZone(local)} />);
    expect(document.cookie).not.toContain("tz=");
    expect(router.refresh).not.toHaveBeenCalled();
  });
});
