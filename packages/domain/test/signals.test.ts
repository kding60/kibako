import { describe, expect, it } from "vitest";
import {
  collectHighlights,
  dayPhrase,
  evaluateSignalStrip,
  evaluateSignals,
  groupBySignals,
  latestDate,
  openItems,
  projectForCollection,
  relativeDays,
  type SignalRule,
  signalRuleSchema,
  todayNumber,
  viewConfigSchema,
} from "../src/index.ts";

// Monday 2026-12-07, 10:00 UTC.
const now = new Date("2026-12-07T10:00:00Z");
const utc = { now };
const today = todayNumber(utc);
const rec = (data: Record<string, unknown>, createdAt?: string) => ({ data, createdAt });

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
const lastNoted: SignalRule = {
  when: "latest_date",
  sources: [{ field: "data.last_contact_date" }, { field: "data.touchpoints", key: "date" }],
  label: "Last noted {relative}",
};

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
      annual: true,
      label: "Birthday {day}",
    };
    const r = rec({ birthday: "--12-09" });
    expect(evaluateSignals([rule], r, { now: late })[0]?.text).toBe("Birthday tomorrow");
    expect(evaluateSignals([rule], r, { now: late, timeZone: "America/Los_Angeles" })[0]?.text).toBe(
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
    expect(dayPhrase(30, today)).toBe("Jan 6, 2027");
    expect(relativeDays(-120)).toBe("4 months ago");
  });
});

describe("latestDate: last contact on record", () => {
  it("is the later of the date field and the newest dated item, ignoring future dates", () => {
    const sources = [{ field: "data.last_contact_date" }, { field: "data.touchpoints", key: "date" }];
    expect(
      latestDate(
        { last_contact_date: "2026-08-01", touchpoints: [{ date: "2026-11-30" }, { date: "2026-03-02" }] },
        sources,
        today,
      ),
    ).toBe("2026-11-30");
    expect(
      latestDate({ last_contact_date: "2026-12-01", touchpoints: [{ date: "2026-11-30" }] }, sources),
    ).toBe("2026-12-01");
    expect(
      latestDate({ touchpoints: [{ date: "2027-01-05" }, { date: "2026-10-01" }] }, sources, today),
    ).toBe("2026-10-01");
    expect(
      latestDate({ touchpoints: [{ summary: "no date" }], last_contact_date: "bad" }, sources, today),
    ).toBe(undefined);
    expect(latestDate({}, sources, today)).toBeUndefined();
  });

  it("the latest_date rule says 'Last noted …' only when there is a date", () => {
    expect(
      evaluateSignals(
        [lastNoted],
        rec({ last_contact_date: "2026-08-07", touchpoints: [{ date: "2026-12-06" }] }),
        utc,
      ),
    ).toEqual([{ text: "Last noted yesterday", tone: "neutral" }]);
    expect(evaluateSignals([lastNoted], rec({ touchpoints: [] }), utc)).toEqual([]);
    const old: SignalRule = { ...lastNoted, older_than_days: 60 };
    expect(evaluateSignals([old], rec({ last_contact_date: "2026-11-01" }), utc)).toEqual([]);
    expect(evaluateSignals([old], rec({ last_contact_date: "2026-08-01" }), utc)[0]?.text).toBe(
      "Last noted 4 months ago",
    );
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
    expect(evaluateSignals([overdue], r, utc)).toEqual([
      { text: "Follow up: Overdue · was due 3 days ago", tone: "warn" },
    ]);
    expect(evaluateSignals([dated], r, utc)[0]?.text).toBe("Follow up: Soon · due Friday");
    expect(evaluateSignals([undated], r, utc)[0]).toEqual({ text: "Follow up: Undated A", tone: "neutral" });
    const soon: SignalRule = { ...dated, within_days: 2 };
    expect(evaluateSignals([soon], r, utc)).toEqual([]);
    const count: SignalRule = { when: "open_item", ...followUps, label: "{count} open", label_one: "1 open" };
    expect(evaluateSignals([count], r, utc)[0]?.text).toBe("5 open");
    // {day} on an undated item cannot be filled: the rule does not match.
    expect(evaluateSignals([{ ...undated, label: "Due {day}" }], r, utc)).toEqual([]);
  });

  it("matches nothing when every item is done or the field is not an array", () => {
    const rules = [overdue, dated, undated];
    expect(evaluateSignals(rules, rec({ follow_ups: [{ what: "x", done: true }] }), utc)).toEqual([]);
    expect(evaluateSignals(rules, rec({ follow_ups: "x" }), utc)).toEqual([]);
    expect(evaluateSignals(rules, rec({}), utc)).toEqual([]);
  });

  it("without done_key / date_key every labelled item is open and undated (generic: recipes 'to try')", () => {
    const toTry: SignalRule = {
      when: "open_item",
      field: "data.to_try",
      label_key: "idea",
      label: "Try: {value}",
    };
    expect(
      evaluateSignals([toTry], rec({ to_try: [{ idea: "Miso butter", done: true }] }), utc)[0]?.text,
    ).toBe("Try: Miso butter");
  });
});

describe("context rules", () => {
  const birthday: SignalRule = {
    when: "upcoming",
    field: "data.birthday",
    within_days: 14,
    annual: true,
    label: "Birthday {day}",
    icon: "cake",
    context: [
      {
        when: "count_at_least",
        field: "data.gift_ideas",
        min: 1,
        where: { key: "purchased", equals: false },
        label: "{count} gift ideas",
        label_one: "1 gift idea",
      },
    ],
  };
  const gifts: SignalRule = {
    when: "count_at_least",
    field: "data.gift_ideas",
    min: 1,
    where: { key: "purchased", equals: false },
    label: "{count} gift ideas to buy",
  };

  it("appends matching context to the line, and the strip does not repeat a context field", () => {
    const r = rec({ birthday: "1990-12-11", gift_ideas: [{ idea: "Book", purchased: false }] });
    expect(evaluateSignals([birthday], r, utc)[0]?.text).toBe("Birthday Friday · 1 gift idea");
    expect(evaluateSignalStrip([birthday, gifts], r, utc).map((s) => s.text)).toEqual([
      "Birthday Friday · 1 gift idea",
    ]);
    const far = rec({ birthday: "1990-03-11", gift_ideas: [{ idea: "Book", purchased: false }] });
    expect(evaluateSignalStrip([birthday, gifts], far, utc).map((s) => s.text)).toEqual([
      "1 gift ideas to buy",
    ]);
    expect(evaluateSignals([birthday], rec({ birthday: "--12-08" }), utc)[0]?.text).toBe("Birthday tomorrow");
  });

  it("context rules cannot nest further", () => {
    const nested = { ...birthday, context: [{ ...birthday }] };
    expect(signalRuleSchema.safeParse(nested).success).toBe(false);
    expect(signalRuleSchema.safeParse(birthday).success).toBe(true);
  });
});

describe("equals: a field holding one value", () => {
  const onList: SignalRule = {
    when: "equals",
    field: "data.status",
    value: "on_the_list",
    label: "On your list",
  };

  it("matches only that exact value, and fills {value}", () => {
    expect(evaluateSignals([onList], rec({ status: "on_the_list" }), utc)[0]?.text).toBe("On your list");
    expect(evaluateSignals([onList], rec({ status: "finished" }), utc)).toEqual([]);
    expect(evaluateSignals([onList], rec({}), utc)).toEqual([]);
    const five: SignalRule = { when: "equals", field: "data.rating", value: 5, label: "Rated {value}" };
    expect(evaluateSignals([five], rec({ rating: 5 }), utc)[0]?.text).toBe("Rated 5");
    expect(evaluateSignals([five], rec({ rating: "5" }), utc)).toEqual([]);
  });

  it("labels_by picks the words for another field's value, else the plain label", () => {
    const started: SignalRule = {
      when: "equals",
      field: "data.status",
      value: "started",
      label: "Started",
      labels_by: { field: "data.kind", labels: { book: "Reading", game: "Playing" } },
    };
    const text = (data: Record<string, unknown>) => evaluateSignals([started], rec(data), utc)[0]?.text;
    expect(text({ status: "started", kind: "book" })).toBe("Reading");
    expect(text({ status: "started", kind: "game" })).toBe("Playing");
    expect(text({ status: "started", kind: "film" })).toBe("Started");
    expect(text({ status: "started" })).toBe("Started");
    expect(text({ status: "started", kind: "toString" })).toBe("Started");
  });
});

describe("each kind of rule, at its edges", () => {
  const birthday: SignalRule = {
    when: "upcoming",
    field: "data.born",
    annual: true,
    within_days: 30,
    label: "Birthday {relative}",
  };
  const old: SignalRule = { when: "older_than", field: "data.at", days: 60, label: "From {relative}" };
  const top: SignalRule = { when: "at_least", field: "data.stars", value: 4, label: "{value} stars" };
  const some: SignalRule = {
    when: "count_at_least",
    field: "data.ideas",
    min: 1,
    where: { key: "bought", equals: false },
    label: "{count} ideas",
    label_one: "1 idea",
  };
  const fresh: SignalRule = { when: "created_within", days: 7, label: "Added {relative}" };
  it.each<[string, SignalRule, Record<string, unknown>, string | undefined]>([
    ["today", birthday, { born: "1990-12-07" }, "Birthday today"],
    ["this year's has gone, next year's is near", birthday, { born: "1990-01-02" }, "Birthday in 4 weeks"],
    ["no year known", birthday, { born: "--01-02" }, "Birthday in 4 weeks"],
    ["yesterday is a year away", birthday, { born: "1990-12-06" }, undefined],
    ["no such day", birthday, { born: "1990-02-31" }, undefined],
    ["old enough", old, { at: "2026-10-08" }, "From 2 months ago"],
    ["a day short", old, { at: "2026-10-09" }, undefined],
    ["enough", top, { stars: 4 }, "4 stars"],
    ["not enough", top, { stars: 3 }, undefined],
    ["one", some, { ideas: [{ bought: false }, { bought: true }] }, "1 idea"],
    ["several", some, { ideas: [{ bought: false }, { bought: false }] }, "2 ideas"],
    ["none left", some, { ideas: [{ bought: true }] }, undefined],
  ])("%s", (_name, rule, data, text) => {
    expect(evaluateSignals([rule], rec(data), utc)[0]?.text).toBe(text);
  });

  it("created_within reads when the note was made", () => {
    const text = (at: string) => evaluateSignals([fresh], rec({}, at), utc)[0]?.text;
    expect(text("2026-11-30T23:00:00Z")).toBe("Added 7 days ago");
    expect(text("2026-11-29T23:00:00Z")).toBeUndefined();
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
      annual: true,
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
  });
});

describe("view schema: new rule kinds, checklist due_key, links block, highlights", () => {
  it("rejects malformed rules", () => {
    const bad = [
      { when: "latest_date", sources: [], label: "x" },
      { when: "latest_date", sources: [{ field: "touchpoints" }], label: "x" },
      { when: "open_item", field: "data.x", label: "x" },
      { when: "open_item", field: "data.x", label_key: "what", due: "soon", label: "x" },
      { when: "open_item", field: "data.x", label_key: "what", label: "x", extra: 1 },
    ];
    for (const rule of bad)
      expect(signalRuleSchema.safeParse(rule).success, JSON.stringify(rule)).toBe(false);
  });

  it("accepts highlights, a checklist due_key and a links block", () => {
    const view = {
      collection: {
        cards: { type: "card", header: { title: "data.name" }, body: [] },
        highlights: { rules: [overdue] },
      },
      detail: {
        header: { title: "data.name" },
        layout: "one_column",
        main: [
          {
            type: "checklist",
            field: "data.follow_ups",
            label_key: "what",
            checked_key: "done",
            due_key: "due",
          },
          { type: "links", items: [{ field: "data.emails", kind: "email" }] },
        ],
      },
    };
    expect(viewConfigSchema.safeParse(view).success).toBe(true);
    expect(
      viewConfigSchema.safeParse({ ...view, collection: { ...view.collection, highlights: { rules: [] } } })
        .success,
    ).toBe(false);
  });
});

describe("projectForCollection", () => {
  it("keeps only the fields a collection reads; arrays read through item keys keep only those keys", () => {
    const collection = {
      cards: {
        type: "card" as const,
        header: { title: "data.name" },
        body: [{ type: "signal" as const, rules: [overdue, lastNoted] }],
      },
    };
    const data = {
      name: "Sarah",
      notes: "long private notes",
      last_contact_date: "2026-11-01",
      touchpoints: [{ date: "2026-11-20", summary: "Lunch", channel: "in_person" }, "odd"],
      follow_ups: [{ what: "Send", due: "2026-12-01", done: false, created: "2026-11-20" }],
    };
    expect(projectForCollection(data, collection)).toEqual({
      name: "Sarah",
      last_contact_date: "2026-11-01",
      touchpoints: [{ date: "2026-11-20" }, "odd"],
      follow_ups: [{ what: "Send", due: "2026-12-01", done: false }],
    });
    // The projection evaluates exactly like the full record.
    expect(
      evaluateSignals([overdue, lastNoted], { data: projectForCollection(data, collection) }, utc),
    ).toEqual(evaluateSignals([overdue, lastNoted], { data }, utc));
  });
});
