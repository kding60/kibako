import { describe, expect, it } from "vitest";
import { type DetailBlock, type LintRule, lintView, type ViewConfig } from "../src/index.ts";
import { type SampleType, sampleType, sampleView } from "./fixtures/sample-type.ts";

const lint = (type: SampleType) => lintView(type.schema, type.view);

const rules = (type: SampleType): LintRule[] => [...new Set(lint(type).map((i) => i.rule))];
const withView = (mutate: (v: ViewConfig) => void): SampleType => {
  const view = structuredClone(sampleView);
  mutate(view);
  return sampleType({ view });
};

describe("lintView", () => {
  it("passes a valid view", () => {
    expect(lint(sampleType())).toEqual([]);
  });

  it("a detail subtitle may join several fields; each one must exist", () => {
    const joined = (fields: string[]) =>
      withView((v) => {
        v.detail.header.subtitle = { fields, separator: " at " };
      });
    expect(lint(joined(["data.title", "data.notes"]))).toEqual([]);
    const issues = lint(joined(["data.title", "data.nope_detail_sub"]));
    expect(issues.map((i) => i.rule)).toEqual(["field_ref"]);
    expect(issues[0]?.path).toBe("view/detail/header/subtitle/fields/1");
  });

  it("view must parse", () => {
    const issues = lint(withView((v) => Object.assign(v.detail, { layout: "three_column" })));
    expect(issues.map((i) => i.rule)).toEqual(["view_schema"]);
    expect(issues[0]?.path).toBe("view/detail/layout");
  });

  describe("field refs resolve", () => {
    it("catches an unknown top-level field", () => {
      const issues = lint(withView((v) => v.detail.main.push({ type: "markdown", field: "data.nope" })));
      expect(issues).toEqual([
        {
          rule: "field_ref",
          path: "view/detail/main/2/field",
          message: '"data.nope" is not one of this type\'s fields',
        },
      ]);
    });
    it("catches an unknown nested field", () => {
      expect(
        rules(
          withView((v) =>
            v.detail.sidebar?.push({ type: "key_value", fields: [{ field: "data.macros.protein" }] }),
          ),
        ),
      ).toEqual(["field_ref"]);
    });
    it("catches an unknown array item key", () => {
      const issues = lint(
        withView((v) => {
          v.detail.main[0] = {
            type: "timeline",
            field: "data.events",
            date_key: "when",
            title_key: "summary",
          };
        }),
      );
      expect(issues.map((i) => [i.rule, i.message])).toEqual([
        ["field_ref", 'date_key "when" is not a property of the items of "data.events"'],
      ]);
    });
    it("catches item keys on a non-object array", () => {
      expect(
        rules(
          withView((v) => v.detail.main.push({ type: "checklist", field: "data.tags", label_key: "item" })),
        ),
      ).toEqual(["field_ref"]);
    });
  });

  describe("field types", () => {
    it("toggle must target a boolean", () => {
      const issues = lint(
        withView((v) =>
          v.collection.cards?.body.push({
            type: "button",
            label: "Toggle",
            action: { type: "patch_field", field: "data.title", toggle: true },
          }),
        ),
      );
      expect(issues.map((i) => i.rule)).toEqual(["field_type"]);
      expect(issues[0]?.message).toContain("boolean");
    });
    it("scalable checklist requires quantity_key", () => {
      expect(
        rules(
          withView((v) =>
            v.detail.main.push({
              type: "checklist",
              field: "data.ingredients",
              label_key: "item",
              scalable: true,
            }),
          ),
        ),
      ).toEqual(["field_type"]);
    });
    // Broken types: each view element / renderer pointed at a field of the wrong JSON type.
    const typeTypo: Array<[string, (v: ViewConfig) => void]> = [
      [
        "numbered_steps on a string",
        (v) => v.detail.main.push({ type: "numbered_steps", field: "data.notes" }),
      ],
      [
        "numbered_steps on an object array",
        (v) => v.detail.main.push({ type: "numbered_steps", field: "data.events" }),
      ],
      ["tag_list on a boolean", (v) => v.detail.main.push({ type: "tag_list", field: "data.done" })],
      [
        "badge_list on a number",
        (v) => v.collection.cards?.body.push({ type: "badge_list", field: "data.rating" }),
      ],
      [
        "badge_list on an object array",
        (v) => v.collection.cards?.body.push({ type: "badge_list", field: "data.ingredients" }),
      ],
      [
        "timeline on a string",
        (v) =>
          v.detail.main.push({
            type: "timeline",
            field: "data.title",
            date_key: "date",
            title_key: "summary",
          }),
      ],
      ["checklist on an object", (v) => v.detail.main.push({ type: "checklist", field: "data.macros" })],
      [
        "currency renderer on a string",
        (v) =>
          v.detail.sidebar?.push({
            type: "key_value",
            fields: [{ field: "data.title", renderer: "currency" }],
          }),
      ],
      [
        "number renderer on an array",
        (v) =>
          v.detail.sidebar?.push({ type: "key_value", fields: [{ field: "data.tags", renderer: "number" }] }),
      ],
      [
        "rating renderer in a metric on a string",
        (v) =>
          v.collection.cards?.body.push({
            type: "metric_row",
            metrics: [{ label: "R", field: "data.notes", renderer: "rating" }],
          }),
      ],
      [
        "date renderer on a number",
        (v) =>
          v.collection.cards?.body.push({
            type: "field",
            display: { field: "data.rating", renderer: "date" },
          }),
      ],
    ];
    it.each(typeTypo)("rejects %s", (_name, mutate) => {
      // (a timeline on a string also reports its item keys as unresolvable field_refs)
      const issues = lint(withView(mutate)).filter((i) => i.rule !== "field_ref");
      expect(issues.map((i) => i.rule)).toEqual(["field_type"]);
      expect(issues[0]?.message).toMatch(/must be (a|an) /);
    });

    it("accepts the matching types (string / string[] badge lists, numeric renderers, date strings)", () => {
      const type = withView((v) => {
        v.collection.cards?.body.push({ type: "badge_list", field: "data.title" });
        v.collection.cards?.body.push({
          type: "field",
          display: { field: "data.macros.calories", renderer: "currency" },
        });
        v.detail.main.push(
          { type: "tag_list", field: "data.tags" },
          { type: "numbered_steps", field: "data.tags" },
        );
        v.detail.main.push({ type: "checklist", field: "data.tags" });
        v.detail.sidebar?.push({ type: "key_value", fields: [{ field: "data.notes", renderer: "date" }] });
      });
      expect(lint(type)).toEqual([]);
    });

    it("checked_key must be a boolean item property", () => {
      expect(
        rules(
          withView((v) =>
            v.detail.main.push({
              type: "checklist",
              field: "data.ingredients",
              label_key: "item",
              checked_key: "unit",
            }),
          ),
        ),
      ).toEqual(["field_type"]);
    });
  });

  describe("card design elements (cover, avatar, facts, signal, joined subtitle)", () => {
    const card = (v: ViewConfig) => {
      const c = v.collection.cards;
      if (!c) throw new Error("sample view has cards");
      return c;
    };

    it("accepts valid cover / avatar / facts / signal / joined subtitle", () => {
      const type = withView((v) => {
        const c = card(v);
        c.cover = { field: "data.title", tint_field: "data.notes", label_field: "data.notes" };
        c.header.subtitle = { fields: ["data.title", "data.notes"], separator: " at " };
        c.header.left = [{ type: "avatar", field: "data.title" }];
        c.body.push(
          {
            type: "facts",
            items: [
              { label: "Calories", field: ["data.rating", "data.macros.calories"], icon: "flame" },
              { label: "Rating", field: "data.rating", renderer: "rating" },
            ],
          },
          {
            type: "signal",
            rules: [
              {
                when: "upcoming",
                field: "data.notes",
                within_days: 30,
                annual: true,
                label: "Soon {relative}",
              },
              { when: "at_least", field: "data.rating", value: 5, label: "Favourite" },
              {
                when: "count_at_least",
                field: "data.ingredients",
                min: 1,
                where: { key: "have", equals: false },
                label: "{count} to buy",
              },
              { when: "created_within", days: 3, label: "New" },
            ],
          },
        );
      });
      expect(lint(type)).toEqual([]);
    });

    it("catches unknown fields in covers, subtitles, facts and signals", () => {
      const issues = lint(
        withView((v) => {
          const c = card(v);
          c.cover = { field: "data.nope_cover" };
          c.header.subtitle = { fields: ["data.title", "data.nope_sub"], separator: " " };
          c.body.push(
            { type: "facts", items: [{ label: "X", field: ["data.rating", "data.nope_fact"] }] },
            { type: "signal", rules: [{ when: "present", field: "data.nope_signal", label: "x" }] },
          );
        }),
      ).filter((i) => i.rule === "field_ref");
      const text = issues.map((i) => i.message).join(" ");
      for (const name of ["nope_cover", "nope_sub", "nope_fact", "nope_signal"]) expect(text).toContain(name);
    });

    it("checks field types: summed facts are numbers, date rules strings, counts arrays, where keys exist", () => {
      const issues = lint(
        withView((v) => {
          card(v).body.push(
            { type: "facts", items: [{ label: "X", field: ["data.rating", "data.title"] }] },
            {
              type: "signal",
              rules: [
                { when: "upcoming", field: "data.rating", within_days: 3, label: "x" },
                { when: "at_least", field: "data.title", value: 1, label: "x" },
                { when: "count_at_least", field: "data.title", min: 1, label: "x" },
                {
                  when: "count_at_least",
                  field: "data.ingredients",
                  min: 1,
                  where: { key: "nope", equals: 1 },
                  label: "x",
                },
              ],
            },
          );
        }),
      );
      const at = issues.map((i) => `${i.rule}@${i.path}`);
      expect(at).toEqual(
        expect.arrayContaining([
          expect.stringMatching(/^field_type@.*\/items\/0\/field\/1$/),
          expect.stringMatching(/^field_type@.*\/rules\/0\/field$/),
          expect.stringMatching(/^field_type@.*\/rules\/1\/field$/),
          expect.stringMatching(/^field_type@.*\/rules\/2\/field$/),
          expect.stringMatching(/^field_ref@.*\/rules\/3\/field$/),
        ]),
      );
    });

    it("rejects malformed signal rules and icon names", () => {
      const bad = withView((v) => {
        card(v).body.push({
          type: "signal",
          // @ts-expect-error unknown rule kind
          rules: [{ when: "sometimes", field: "data.title", label: "x" }],
        });
      });
      expect(rules(bad)).toContain("view_schema");
      const badIcon = withView((v) => {
        card(v).body.push({ type: "facts", items: [{ label: "X", field: "data.title", icon: "<svg>" }] });
      });
      expect(rules(badIcon)).toContain("view_schema");
    });
  });
});

describe("page strip, sections, servings and follow-along", () => {
  it("a full use of strip, signals, sections, servings, note, icons, empty and follow_along lints clean", () => {
    const type = withView((v) => {
      v.collection.sections = {
        groups: [
          { title: "Rated", rules: [{ when: "at_least", field: "data.rating", value: 4, label: "Rated" }] },
        ],
        rest: { title: "Everything", letters: true },
      };
      v.detail.strip = [
        { type: "stat_row", stats: [{ label: "Kcal", field: "data.macros.calories" }] },
        { type: "signals", rules: [{ when: "present", field: "data.notes", label: "Has notes" }] },
      ];
      v.detail.sidebar_position = "start";
      v.detail.sidebar_title = "Keep in mind";
      v.detail.follow_along = { label: "Cooking mode" };
      v.detail.main = [
        {
          ...(v.detail.main[0] as Extract<DetailBlock, { type: "timeline" }>),
          icons: { call: "phone" },
        },
        { type: "markdown", title: "Notes", field: "data.notes", style: "note" },
      ];
      const list = v.detail.sidebar?.[0];
      if (list?.type === "checklist") list.servings_field = "data.rating";
    });
    expect(lint(type)).toEqual([]);
  });

  it("field refs in sections, strip signals and servings_field are checked like any other", () => {
    const issues = lint(
      withView((v) => {
        v.collection.sections = {
          groups: [{ title: "G", rules: [{ when: "present", field: "data.nope", label: "x" }] }],
          rest: { title: "All" },
        };
        v.detail.strip = [
          { type: "signals", rules: [{ when: "older_than", field: "data.title", days: 3, label: "x" }] },
        ];
        const list = v.detail.sidebar?.[0];
        if (list?.type === "checklist") list.servings_field = "data.title";
      }),
    );
    expect(issues.map((i) => [i.rule, i.path])).toEqual([
      ["field_ref", "view/collection/sections/groups/0/rules/0/field"],
      ["field_type", "view/detail/sidebar/0/servings_field"],
    ]);
  });

  it("servings_field needs a scalable checklist; sidebar options need two columns", () => {
    const noScale = lint(
      withView((v) => {
        const list = v.detail.sidebar?.[0];
        if (list?.type === "checklist") {
          list.scalable = false;
          list.servings_field = "data.rating";
        }
      }),
    );
    expect(noScale.map((i) => i.rule)).toContain("view_schema");
    const oneColumn = lint(
      withView((v) => {
        v.detail.layout = "one_column";
        delete v.detail.sidebar;
        v.detail.sidebar_title = "Nope";
      }),
    );
    expect(oneColumn.map((i) => i.path)).toContain("view/detail/sidebar_position");
  });
});

describe("follow-ups, context, highlights and links", () => {
  it("latest_date, open_item, context, highlights, checklist due_key and links lint clean when the fields fit", () => {
    const type = withView((v) => {
      v.collection.highlights = {
        rules: [
          {
            when: "open_item",
            field: "data.ingredients",
            label_key: "item",
            date_key: "unit",
            done_key: "have",
            due: "overdue",
            label: "{value}",
            context: [{ when: "present", field: "data.notes", label: "notes" }],
          },
          {
            when: "latest_date",
            sources: [{ field: "data.notes" }, { field: "data.events", key: "date" }],
            label: "Last {relative}",
          },
        ],
      };
      v.detail.main = [
        ...v.detail.main,
        {
          type: "checklist",
          field: "data.ingredients",
          label_key: "item",
          checked_key: "have",
          due_key: "unit",
        },
        {
          type: "links",
          items: [
            { field: "data.tags", kind: "email" },
            { field: "data.notes", kind: "phone" },
            { field: "data.events", kind: "url", label_key: "summary", url_key: "channel" },
          ],
        },
      ];
    });
    expect(lint(type)).toEqual([]);
  });

  it("checks the new rules' fields, item keys and types", () => {
    const issues = lint(
      withView((v) => {
        v.collection.highlights = {
          rules: [
            {
              when: "open_item",
              field: "data.ingredients",
              label_key: "nope_label",
              done_key: "item",
              label: "x",
              context: [{ when: "present", field: "data.nope_context", label: "y" }],
            },
            {
              when: "latest_date",
              sources: [{ field: "data.rating" }, { field: "data.title", key: "date" }],
              label: "x",
            },
            { when: "open_item", field: "data.title", label_key: "x", label: "x" },
          ],
        };
        v.detail.main = [
          ...v.detail.main,
          { type: "checklist", field: "data.ingredients", label_key: "item", due_key: "quantity" },
          {
            type: "links",
            items: [
              { field: "data.rating", kind: "email" },
              { field: "data.events", kind: "url", url_key: "nope_url" },
            ],
          },
        ];
      }),
    );
    const at = issues.map((i) => `${i.rule} ${i.path} ${i.message}`).join("\n");
    expect(at).toMatch(/field_ref view\/collection\/highlights\/rules\/0\/field label_key "nope_label"/);
    expect(at).toMatch(
      /field_type view\/collection\/highlights\/rules\/0\/field done_key "item" must be a boolean/,
    );
    expect(at).toMatch(/field_ref view\/collection\/highlights\/rules\/0\/context\/0\/field/);
    expect(at).toMatch(/field_type view\/collection\/highlights\/rules\/1\/sources\/0\/field/);
    expect(at).toMatch(/field_type view\/collection\/highlights\/rules\/1\/sources\/1\/field/);
    expect(at).toMatch(/field_type view\/collection\/highlights\/rules\/2\/field/);
    expect(at).toMatch(/due_key "quantity" must be a string/);
    expect(at).toMatch(/field_type view\/detail\/main\/\d\/items\/0\/field/);
    expect(at).toMatch(/url_key "nope_url"/);
  });
});

describe("list block", () => {
  it("lints clean for a list of strings and for objects with string label and note keys", () => {
    const type = withView((v) => {
      v.detail.main = [
        ...v.detail.main,
        { type: "list", title: "Points", field: "data.tags" },
        { type: "list", field: "data.events", label_key: "summary", note_key: "channel", style: "quote" },
      ];
    });
    expect(lint(type)).toEqual([]);
  });

  it("checks the field's type and the item keys", () => {
    const issues = lint(
      withView((v) => {
        v.detail.main = [
          ...v.detail.main,
          { type: "list", field: "data.ingredients" },
          { type: "list", field: "data.ingredients", label_key: "quantity" },
          { type: "list", field: "data.events", label_key: "summary", note_key: "nope_note" },
        ];
      }),
    );
    const at = issues.map((i) => `${i.rule} ${i.path} ${i.message}`).join("\n");
    expect(at).toMatch(/field_type view\/detail\/main\/\d\/field "data.ingredients" must be/);
    expect(at).toMatch(/label_key "quantity" must be a string item property/);
    expect(at).toMatch(/field_ref view\/detail\/main\/\d\/field note_key "nope_note"/);
  });

  it("a note_key needs a label_key", () => {
    const issues = lint(
      withView((v) => {
        v.detail.main = [...v.detail.main, { type: "list", field: "data.tags", note_key: "x" }];
      }),
    );
    expect(issues.map((i) => i.rule)).toContain("view_schema");
  });
});

describe("excerpt card element", () => {
  it("needs a string field", () => {
    const ok = withView((v) => {
      v.collection.cards?.body.push({ type: "excerpt", field: "data.notes", lines: 3 });
    });
    expect(lint(ok)).toEqual([]);
    const issues = lint(
      withView((v) => {
        v.collection.cards?.body.push({ type: "excerpt", field: "data.tags" });
      }),
    );
    expect(issues.map((i) => [i.rule, i.path])).toEqual([
      ["field_type", "view/collection/cards/body/2/field"],
    ]);
  });
});
