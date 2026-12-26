// @vitest-environment jsdom
// The month at the top of the Journal: December 2026, on the 23rd.
import type { DatedLine } from "@core/vault/view";
import type { ViewRecord } from "@core/views";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { weeksOf } from "../src/daily-notes.ts";
import type { Host } from "../src/ui.tsx";

const { TFile } = await import("obsidian");
const { JournalMonth } = await import("../src/journal-month.tsx");

afterEach(cleanup);

const line = (date: string, title: string, tone: "neutral" | "warn" = "neutral") =>
  ({
    date,
    record: { id: `people/${title}.md`, type: "person", title, data: {} },
    signal: { text: "send it", tone },
  }) as unknown as DatedLine<ViewRecord>;

function open(lines: DatedLine<ViewRecord>[]) {
  const host = { openToday: vi.fn(), openDay: vi.fn() };
  const show = vi.fn();
  const written = new Map([["2026-12-22", Object.assign(new TFile(), { path: "daily/2026-12-22.md" })]]);
  const at = (month: string) => (
    <JournalMonth
      host={host as unknown as Host}
      today="2026-12-23"
      month={{ month, firstWeekday: 1, written: new Map(written), lines }}
      show={show}
    />
  );
  const page = render(at("2026-12"));
  return { host, show, written, turn: (month: string) => page.rerender(at(month)) };
}
const day = (name: RegExp) => screen.getByLabelText(name);

it("a written day is a link to its note; any other shows what is due and can be written", () => {
  const { host } = open([line("2026-12-26", "Ada"), line("2026-12-28", "Bea")]);
  expect(day(/December 22, written/).getAttribute("href")).toBe("kibako-file:daily%2F2026-12-22.md");
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  fireEvent.click(day(/December 26, 1 reminder/));
  expect(screen.getByRole("heading", { name: "Saturday, December 26" })).toBeTruthy();
  expect(within(screen.getByRole("listitem")).getByText("Ada")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Write this day’s note" }));
  expect(host.openDay).toHaveBeenCalledWith("2026-12-26");
  // Pressed again, the whole month is back.
  fireEvent.click(day(/December 26/));
  expect(screen.getByRole("heading", { name: "In December" })).toBeTruthy();
  fireEvent.click(day(/^Today, /));
  fireEvent.click(screen.getByRole("button", { name: "Write today’s note" }));
  expect(host.openToday).toHaveBeenCalled();
});

it("says in words that something is late, and has the rest of a long list one press away", () => {
  open(
    ["01", "24", "25", "26", "27", "28"].map((d, i) => line(`2026-12-${d}`, `N${i}`, i ? "neutral" : "warn")),
  );
  expect(screen.getAllByRole("listitem")).toHaveLength(4);
  expect(screen.getByText(/· late/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Show all 6" }));
  expect(screen.getAllByRole("listitem")).toHaveLength(6);
});

it("is one stop for the Tab key, with the arrows inside, and Today brings the keyboard along", () => {
  const { show, turn } = open([]);
  expect(document.querySelectorAll("table [tabindex='0']")).toHaveLength(1);
  day(/^Today, /).focus();
  for (const key of ["ArrowDown", "ArrowRight", "ArrowDown"])
    fireEvent.keyDown(document.activeElement as Element, { key });
  // There is no week after this one to go to.
  expect((document.activeElement as HTMLElement).dataset.day).toBe("2026-12-31");
  fireEvent.click(screen.getByRole("button", { name: "Later month" }));
  expect(show).toHaveBeenLastCalledWith("2027-01");
  turn("2027-01");
  fireEvent.click(screen.getByRole("button", { name: "Today" }));
  expect(show).toHaveBeenLastCalledWith("2026-12");
  turn("2026-12");
  expect((document.activeElement as HTMLElement).dataset.day).toBe("2026-12-23");
});

it("a chosen day whose note comes from elsewhere becomes its link, and keeps the keyboard", () => {
  const { written, turn } = open([]);
  day(/December 26/).focus();
  fireEvent.click(day(/December 26/));
  written.set("2026-12-26", Object.assign(new TFile(), { path: "daily/2026-12-26.md" }));
  turn("2026-12");
  expect(screen.getByRole("heading", { name: "In December" })).toBeTruthy();
  expect(document.activeElement).toBe(day(/December 26, written/));
});

it("the same task twice on a day does not follow to the next", () => {
  open([line("2026-12-26", "Ada"), line("2026-12-26", "Ada"), line("2026-12-28", "Bea")]);
  fireEvent.click(day(/December 26, 2 reminders/));
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  fireEvent.click(day(/December 28/));
  expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Beasend it"]);
});

it("weeks begin on the day the person's do", () => {
  expect(weeksOf("2026-02", 0).map((w) => w.length)).toEqual([7, 7, 7, 7]);
  expect(weeksOf("2026-02", 1)[0]).toEqual([...Array(6).fill(null), "2026-02-01"]);
  expect(weeksOf("2028-02", 1).flat().filter(Boolean)).toHaveLength(29);
});
