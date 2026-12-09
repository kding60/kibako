import { recipesPack, relationshipsPack } from "@core/packs";
import { describe, expect, it } from "vitest";
import { collectHighlights } from "@/lib/view-utils/signals";

// Sunday 2026-12-06, 10:00 UTC.
const now = new Date("2026-12-06T10:00:00Z");
const person = (id: string, title: string, data: Record<string, unknown>) => ({
  id,
  title,
  packType: "relationships",
  data: { name: title, ...data },
});

describe("collectHighlights (Home: Worth a look, 2026-12-07)", () => {
  const people = relationshipsPack.view.collection.highlights?.rules;
  const recipes = recipesPack.view.collection.highlights?.rules;

  it("lists follow-ups overdue or due within a week and near birthdays with context; no contact-age nudges", () => {
    const list = collectHighlights(
      [
        {
          rules: people,
          records: [
            person("a", "Elena", { last_contact_date: "2026-03-21" }),
            person("b", "Mum", { gift_ideas: [{ idea: "Scarf", purchased: false }] }),
            person("c", "Priya", {
              birthday: "--12-11",
              gift_ideas: [{ idea: "Book", purchased: false }],
            }),
            person("d", "Tom", { follow_ups: [{ what: "Send the deck", due: "2026-12-03", done: false }] }),
            person("e", "Dev", { follow_ups: [{ what: "Intro to Sam", due: "2026-12-08", done: false }] }),
            person("f", "Ana", { follow_ups: [{ what: "Call back", due: "2026-12-30", done: false }] }),
            person("g", "Sol", { follow_ups: [{ what: "Lend the book", done: false }] }),
            person("h", "Kai", { birthday: "--12-25" }),
          ],
        },
        { rules: recipes, records: [] },
      ],
      { now },
      6,
    );
    expect(list.map((h) => [h.record.title, h.signal.text, h.signal.tone])).toEqual([
      ["Tom", "Follow up: Send the deck · was due 3 days ago", "warn"],
      ["Dev", "Follow up: Intro to Sam · due Tuesday", "neutral"],
      ["Priya", "Birthday Friday · 1 gift idea", "neutral"],
    ]);
  });

  it("uses the viewer's day: late on Dec 6 in Los Angeles (Dec 7 UTC) a Dec 7 follow-up is due tomorrow", () => {
    const late = new Date("2026-12-07T05:00:00Z");
    const records = [person("a", "Dev", { follow_ups: [{ what: "Call", due: "2026-12-07", done: false }] })];
    expect(collectHighlights([{ rules: people, records }], { now: late }, 5)[0]?.signal.text).toBe(
      "Follow up: Call · due today",
    );
    expect(
      collectHighlights([{ rules: people, records }], { now: late, timeZone: "America/Los_Angeles" }, 5)[0]
        ?.signal.text,
    ).toBe("Follow up: Call · due tomorrow");
  });

  it("respects the limit and ignores packs without highlight rules", () => {
    const records = ["a", "b", "c"].map((id) => person(id, id, { birthday: "--12-10" }));
    expect(collectHighlights([{ rules: people, records }], { now }, 2)).toHaveLength(2);
    expect(collectHighlights([{ rules: [], records }], { now }, 5)).toEqual([]);
    expect(collectHighlights([{ rules: undefined, records }], { now }, 5)).toEqual([]);
  });
});
