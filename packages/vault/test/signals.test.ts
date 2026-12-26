import { describe, expect, it } from "vitest";
import {
  collectHighlights,
  datedLines,
  dayPhrase,
  evaluateSignalStrip,
  firstSignal,
  groupBySignals,
  openItems,
  relativeDays,
  type SignalRule,
  todayNumber,
} from "../src/view/index.ts";

// Monday 2026-12-07, 10:00 UTC.
const now = new Date("2026-12-07T10:00:00Z");
const utc = { now };
const today = todayNumber(utc);
const rec = (data: Record<string, unknown>) => ({ data });

const followUps = { field: "data.follow_ups", label_key: "what", date_key: "due", done_key: "done" } as const;
const overdue: SignalRule = {
  when: "open_item",
  ...followUps,
  due: "overdue",
  label: "Follow up: {value} · was due {relative}",
  tone: "warn",
};
const dated: SignalRule = {
  when: "open_item",
  ...followUps,
  due: "upcoming",
  label: "Follow up: {value} · due {day}",
};
const undated: SignalRule = { when: "open_item", ...followUps, due: "undated", label: "Follow up: {value}" };
describe("today in the viewer's time zone", () => {
  it("uses the zone's calendar day, UTC without one or for an unknown zone", () => {
    // 2026-12-08 01:30 UTC is still Dec 7 in Los Angeles and already Dec 8 in Tokyo.
    const late = new Date("2026-12-08T01:30:00Z");
    const day = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);
    expect(todayNumber({ now: late })).toBe(day("2026-12-08"));
    expect(todayNumber({ now: late, timeZone: "America/Los_Angeles" })).toBe(day("2026-12-07"));
    expect(todayNumber({ now: late, timeZone: "Asia/Tokyo" })).toBe(day("2026-12-08"));
    expect(todayNumber({ now: late, timeZone: "Not/AZone" })).toBe(day("2026-12-08"));
  });

  it("a birthday tomorrow in UTC is still 'in 2 days' for a viewer whose day has not turned yet", () => {
    const late = new Date("2026-12-08T01:30:00Z");
    const rule: SignalRule = {
      when: "upcoming",
      field: "data.birthday",
      within_days: 14,
      label: "Birthday {day}",
    };
    const r = rec({ birthday: "--12-09" });
    expect(firstSignal([rule], r, { now: late })?.text).toBe("Birthday tomorrow");
    expect(firstSignal([rule], r, { now: late, timeZone: "America/Los_Angeles" })?.text).toBe(
      "Birthday Wednesday",
    );
  });
});

describe("dayPhrase / relativeDays", () => {
  it("says today / tomorrow / yesterday, the weekday within a week, else the date", () => {
    expect(dayPhrase(0, today)).toBe("today");
    expect(dayPhrase(1, today)).toBe("tomorrow");
    expect(dayPhrase(-1, today)).toBe("yesterday");
    expect(dayPhrase(4, today)).toBe("Friday");
    expect(dayPhrase(12, today)).toBe("Dec 19");
    expect(dayPhrase(30, today)).toBe("Jan 6");
    expect(dayPhrase(300, today)).toBe("Oct 3, 2027");
    expect(relativeDays(-120)).toBe("4 months ago");
  });
});

describe("open_item: follow-ups", () => {
  const items = [
    { what: "Undated A", done: false },
    { what: "Later", due: "2026-12-20" },
    { what: "Done overdue", due: "2026-11-01", done: true },
    { what: "Overdue", due: "2026-12-04" },
    { what: "Soon", due: "2026-12-11" },
    { what: "Undated B" },
    { what: "", due: "2026-12-01" },
    "not an object",
  ];

  it("orders open items: overdue (oldest first), then soonest due, then undated in stored order", () => {
    expect(openItems(items, followUps, today).map((i) => i.label)).toEqual([
      "Overdue",
      "Soon",
      "Later",
      "Undated A",
      "Undated B",
    ]);
    expect(openItems(items, followUps, today)[0]).toEqual({ index: 3, label: "Overdue", days: -3 });
  });

  it("each due filter picks the most urgent matching item and fills its tokens", () => {
    const r = rec({ follow_ups: items });
    expect(firstSignal([overdue], r, utc)).toEqual({
      text: "Follow up: Overdue · was due 3 days ago",
      tone: "warn",
    });
    expect(firstSignal([dated], r, utc)?.text).toBe("Follow up: Soon · due Friday");
    expect(firstSignal([undated], r, utc)).toEqual({ text: "Follow up: Undated A", tone: "neutral" });
    const soon: SignalRule = { ...dated, within_days: 2 };
    expect(firstSignal([soon], r, utc)).toBeUndefined();
    // {day} on an undated item cannot be filled: the rule does not match.
    expect(firstSignal([{ ...undated, label: "Due {day}" }], r, utc)).toBeUndefined();
  });

  it("matches nothing when every item is done or the field is not an array", () => {
    const rules = [overdue, dated, undated];
    expect(firstSignal(rules, rec({ follow_ups: [{ what: "x", done: true }] }), utc)).toBeUndefined();
    expect(firstSignal(rules, rec({ follow_ups: "x" }), utc)).toBeUndefined();
    expect(firstSignal(rules, rec({}), utc)).toBeUndefined();
  });
});

describe("equals: a field holding one value", () => {
  const onList: SignalRule = {
    when: "equals",
    field: "data.status",
    value: "on_the_list",
    label: "On your list",
  };

  it("matches only that exact value", () => {
    expect(firstSignal([onList], rec({ status: "on_the_list" }), utc)?.text).toBe("On your list");
    expect(firstSignal([onList], rec({ status: "finished" }), utc)).toBeUndefined();
    expect(firstSignal([onList], rec({}), utc)).toBeUndefined();
    const ticked: SignalRule = { when: "equals", field: "data.pin", value: true, label: "Always know" };
    expect(firstSignal([ticked], rec({ pin: true }), utc)?.text).toBe("Always know");
    expect(firstSignal([ticked], rec({ pin: "true" }), utc)).toBeUndefined();
  });
});

describe("upcoming, at its edges", () => {
  const birthday: SignalRule = {
    when: "upcoming",
    field: "data.born",
    within_days: 30,
    label: "Birthday {relative}",
  };
  it.each<[string, Record<string, unknown>, string | undefined]>([
    ["today", { born: "1990-12-07" }, "Birthday today"],
    ["this year's has gone, next year's is near", { born: "1990-01-02" }, "Birthday in 4 weeks"],
    ["no year known", { born: "--01-02" }, "Birthday in 4 weeks"],
    ["yesterday is a year away", { born: "1990-12-06" }, undefined],
    ["no such day", { born: "1990-02-31" }, undefined],
  ])("%s", (_name, data, text) => {
    expect(firstSignal([birthday], rec(data), utc)?.text).toBe(text);
  });

  it("the page's strip has one line per field, so tasks and a birthday stand side by side", () => {
    const r = rec({ born: "--12-11", follow_ups: [{ what: "Late", due: "2026-12-01" }, { what: "Any" }] });
    expect(evaluateSignalStrip([overdue, dated, undated, birthday], r, utc).map((x) => x.text)).toEqual([
      "Follow up: Late · was due 6 days ago",
      "Birthday in 4 days",
    ]);
  });
});

describe("groupBySignals and collectHighlights over every record", () => {
  const people: { id: string; data: Record<string, unknown> }[] = Array.from({ length: 250 }, (_, i) => ({
    id: `p${i}`,
    data: {
      name: `Person ${i}`,
      follow_ups:
        i === 7
          ? [{ what: "Overdue thing", due: "2026-12-01" }]
          : i === 180
            ? [{ what: "Due soon", due: "2026-12-09" }]
            : i === 240
              ? [{ what: "Some day" }]
              : i === 3
                ? [{ what: "Due later", due: "2027-02-01" }]
                : [],
      birthday: i === 205 ? "--12-10" : undefined,
    },
  }));

  it("puts everyone with an open follow-up in the group, most urgent first, wherever they are in the list", () => {
    const [group] = groupBySignals([{ title: "Follow-ups", rules: [overdue, dated, undated] }], people, utc);
    expect(group?.items.map((i) => i.record.id)).toEqual(["p7", "p180", "p3", "p240"]);
  });

  it("highlights: overdue first, then the soonest, across types; neither the 100th record nor undated ones are lost", () => {
    const birthday: SignalRule = {
      when: "upcoming",
      field: "data.birthday",
      within_days: 14,
      label: "Birthday {day}",
    };
    const soon: SignalRule = { ...dated, within_days: 7 };
    const highlights = collectHighlights(
      [
        { rules: [overdue, soon, birthday], records: people },
        { rules: undefined, records: [{ id: "r1", data: {} }] },
      ],
      utc,
      6,
    );
    expect(highlights.map((h) => [h.record.id, h.signal.text])).toEqual([
      ["p7", "Follow up: Overdue thing · was due 6 days ago"],
      ["p180", "Follow up: Due soon · due Wednesday"],
      ["p205", "Birthday Thursday"],
    ]);
    const first = collectHighlights([{ rules: [overdue, soon, birthday], records: people }], utc, 1);
    expect(first.map((h) => h.record.id)).toEqual(["p7"]);
    const both = {
      id: "both",
      data: {
        birthday: "--12-10",
        follow_ups: [
          { what: "Late", due: "2026-12-01" },
          { what: "Soon", due: "2026-12-09" },
        ],
      },
    };
    const lines = collectHighlights([{ rules: [overdue, soon, birthday], records: [both] }], utc, 6);
    expect(lines.map((h) => h.signal.text)).toEqual([
      "Follow up: Late · was due 6 days ago",
      "Birthday Thursday",
    ]);
  });
});

describe("datedLines", () => {
  const birthday: SignalRule = {
    when: "upcoming",
    field: "data.birthday",
    within_days: 14,
    label: "Birthday {day}",
  };
  const rules = [overdue, { ...dated, within_days: 7 }, undated, birthday] as SignalRule[];
  const lines = (records: ReturnType<typeof rec>[], month: string) =>
    datedLines([{ rules, records }], month, utc).map((l) => [l.date, l.signal.text, l.signal.tone]);

  it("has every open item and yearly date of the month, late or far off, by day and without naming it", () => {
    const ada = rec({
      birthday: "1988-12-20",
      follow_ups: [
        { what: "Far", due: "2026-12-31" },
        { what: "Late", due: "2026-12-01" },
        { what: "Today", due: "2026-12-07" },
        { what: "Done", due: "2026-12-08", done: true },
        { what: "Whenever" },
        { what: "Next month", due: "2027-01-01" },
      ],
    });
    expect(lines([ada], "2026-12")).toEqual([
      ["2026-12-01", "Follow up: Late", "warn"],
      ["2026-12-07", "Follow up: Today", "neutral"],
      ["2026-12-20", "Birthday", "neutral"],
      ["2026-12-31", "Follow up: Far", "neutral"],
    ]);
  });

  it("keeps a point in a field's own name", () => {
    const rule: SignalRule = { ...birthday, label: "Wedding · church {day}" };
    const found = datedLines([{ rules: [rule], records: [rec({ birthday: "--12-20" })] }], "2026-12", utc);
    expect(found.map((l) => l.signal.text)).toEqual(["Wedding · church"]);
  });

  it("a yearly date comes round in any year, but not before the first", () => {
    const eve = rec({ birthday: "2026-03-02" });
    expect(lines([eve], "2030-03")).toEqual([["2030-03-02", "Birthday", "neutral"]]);
    expect(lines([eve], "2026-03")).toHaveLength(1);
    expect(lines([eve], "2025-03")).toEqual([]);
    expect(lines([rec({ birthday: "--03-02" })], "2025-03")).toHaveLength(1);
  });
});
