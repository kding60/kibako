import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  createPackRegistry,
  type DetailBlock,
  DuplicatePackError,
  definePack,
  type LintRule,
  lintPack,
  MissingMigrationError,
  type PackDefinition,
  PackLintError,
  UnknownPackError,
  upcast,
  type ViewConfig,
} from "../src/index.ts";
import { samplePack, sampleSchema, sampleView } from "./fixtures/sample-pack.ts";

const rules = (pack: PackDefinition): LintRule[] => [...new Set(lintPack(pack).map((i) => i.rule))];
const withView = (mutate: (v: ViewConfig) => void): PackDefinition => {
  const view = structuredClone(sampleView);
  mutate(view);
  return samplePack({ view });
};

describe("lintPack", () => {
  it("passes a valid pack", () => {
    expect(lintPack(samplePack())).toEqual([]);
  });

  describe("rule 1 — identity", () => {
    it.each(["Sample", "a", "1abc", "has-dash", `a${"b".repeat(64)}`])("rejects type %s", (type) => {
      expect(rules(samplePack({ type }))).toEqual(["identity"]);
    });
    it("rejects version < 1 or non-integer", () => {
      expect(rules(samplePack({ version: 0 }))).toContain("identity");
      expect(rules(samplePack({ version: 1.5 }))).toContain("identity");
    });
    it("rejects titleField / identityFields that are not top-level keys", () => {
      const issues = lintPack(
        samplePack({ titleField: "name", identityFields: ["title", "macros.calories"] }),
      );
      expect(issues.map((i) => [i.rule, i.path])).toEqual([
        ["identity", "titleField"],
        ["identity", "identityFields/1"],
      ]);
    });
    it("fieldHints: keys must be top-level schema keys and hints non-empty", () => {
      expect(lintPack(samplePack({ fieldHints: { title: "What you call it." } }))).toEqual([]);
      const issues = lintPack(samplePack({ fieldHints: { nope: "x", title: "  " } }));
      expect(issues.map((i) => [i.rule, i.path])).toEqual([
        ["identity", "fieldHints/nope"],
        ["identity", "fieldHints/title"],
      ]);
    });
    it("sourceLink (spec 08): a top-level string field, and the photo field a real photo field", () => {
      expect(lintPack(samplePack({ sourceLink: { field: "url" } }))).toEqual([]);
      const issues = lintPack(samplePack({ sourceLink: { field: "rating", photoField: "notes" } }));
      expect(issues.map((i) => [i.rule, i.path])).toEqual([
        ["identity", "sourceLink/field"],
        ["identity", "sourceLink/photoField"],
      ]);
      expect(lintPack(samplePack({ sourceLink: { field: "nope" } })).map((i) => i.path)).toEqual([
        "sourceLink/field",
      ]);
    });
    it("the link_preview block points at a string field", () => {
      const ok = withView((v) => v.detail.sidebar?.push({ type: "link_preview", field: "data.url" }));
      expect(lintPack(ok)).toEqual([]);
      const bad = withView((v) => v.detail.sidebar?.push({ type: "link_preview", field: "data.rating" }));
      expect(rules(bad)).toEqual(["field_type"]);
    });
    it("dashboardLead: optional, but never blank", () => {
      expect(lintPack(samplePack({ dashboardLead: "Things you keep." }))).toEqual([]);
      expect(lintPack(samplePack({ dashboardLead: "  " })).map((i) => [i.rule, i.path])).toEqual([
        ["identity", "dashboardLead"],
      ]);
    });
    it("keywordFields: top-level keys whose schema stores them trimmed and lowercase", () => {
      const keyword = z.string().trim().toLowerCase();
      const schema = sampleSchema
        .extend({ kind: keyword.optional(), labels: z.array(keyword).default([]) })
        .strict();
      const pack = (keywordFields: string[]) => samplePack({ schema, keywordFields });
      expect(lintPack(pack(["kind", "labels"]))).toEqual([]);
      // `title` keeps its casing, so showing it capitalised in a form would change what is saved.
      expect(lintPack(pack(["title", "nope"])).map((i) => [i.rule, i.path])).toEqual([
        ["identity", "keywordFields/0"],
        ["identity", "keywordFields/1"],
      ]);
    });
    it("a detail subtitle may join several fields; each one must resolve", () => {
      const joined = (fields: string[]) =>
        withView((v) => {
          v.detail.header.subtitle = { fields, separator: " at " };
        });
      expect(lintPack(joined(["data.title", "data.notes"]))).toEqual([]);
      const issues = lintPack(joined(["data.title", "data.nope_detail_sub"]));
      expect(issues.map((i) => i.rule)).toEqual(["field_ref"]);
      expect(issues[0]?.path).toBe("view/detail/header/subtitle/fields/1");
    });
  });

  it("rule 2 — view must parse", () => {
    const issues = lintPack(withView((v) => Object.assign(v.detail, { layout: "three_column" })));
    expect(issues.map((i) => i.rule)).toEqual(["view_schema"]);
    expect(issues[0]?.path).toBe("view/detail/layout");
  });

  describe("rule 3 — field refs resolve", () => {
    it("catches an unknown top-level field", () => {
      const issues = lintPack(withView((v) => v.detail.main.push({ type: "markdown", field: "data.nope" })));
      expect(issues).toEqual([
        {
          rule: "field_ref",
          path: "view/detail/main/2/field",
          message: '"data.nope" does not exist in the pack schema',
        },
      ]);
    });
    it("catches an unknown nested field", () => {
      expect(
        rules(withView((v) => v.collection.table?.columns.push({ field: "data.macros.protein" }))),
      ).toEqual(["field_ref"]);
    });
    it("catches an unknown array item key", () => {
      const issues = lintPack(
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
    it("checks preview cards and sort fields too", () => {
      expect(rules(withView((v) => (v.collection.sort = { field: "data.zzz", dir: "asc" })))).toEqual([
        "field_ref",
      ]);
      expect(
        rules(withView((v) => (v.preview = { type: "card", header: { title: "data.nope" }, body: [] }))),
      ).toEqual(["field_ref"]);
    });
  });

  describe("rule 4 — field types", () => {
    it("toggle must target a boolean", () => {
      const issues = lintPack(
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
    // Broken packs: each view element / renderer pointed at a field of the wrong JSON type.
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
        (v) => v.collection.table?.columns.push({ field: "data.title", renderer: "currency" }),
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
      const issues = lintPack(withView(mutate)).filter((i) => i.rule !== "field_ref");
      expect(issues.map((i) => i.rule)).toEqual(["field_type"]);
      expect(issues[0]?.message).toMatch(/must be (a|an) /);
    });

    it("accepts the matching types (string / string[] badge lists, numeric renderers, date strings)", () => {
      const pack = withView((v) => {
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
        v.collection.table?.columns.push({ field: "data.notes", renderer: "date" });
      });
      expect(lintPack(pack)).toEqual([]);
    });

    it("titleField and identityFields must be string-typed", () => {
      const issues = lintPack(
        samplePack({ titleField: "rating", identityFields: ["title", "tags", "done"] }),
      );
      expect(issues.map((i) => [i.rule, i.path])).toEqual([
        ["identity", "titleField"],
        ["identity", "identityFields/1"],
        ["identity", "identityFields/2"],
      ]);
      expect(issues[0]?.message).toContain("must be a string field");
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
      const pack = withView((v) => {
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
      expect(lintPack(pack)).toEqual([]);
    });

    it("catches unknown fields in covers, subtitles, facts and signals", () => {
      const issues = lintPack(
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
      const issues = lintPack(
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

  describe("rule 5 — migrations", () => {
    it("version 1 with migrations is rejected", () => {
      expect(rules(samplePack({ migrations: { 1: (d) => d } }))).toEqual(["migrations"]);
    });
    it("requires keys 1..version-1 exactly", () => {
      expect(rules(samplePack({ version: 3, migrations: { 1: (d) => d } }))).toEqual(["migrations"]);
      expect(
        rules(samplePack({ version: 3, migrations: { 1: (d) => d, 2: (d) => d, 3: (d) => d } })),
      ).toEqual(["migrations"]);
      expect(lintPack(samplePack({ version: 3, migrations: { 1: (d) => d, 2: (d) => d } }))).toEqual([]);
    });
  });

  describe("rule 6 — strict schemas", () => {
    it("rejects a non-strict top level", () => {
      const issues = lintPack(samplePack({ schema: sampleSchema.strip() }));
      expect(issues.map((i) => [i.rule, i.path])).toEqual([["strict_schema", "/"]]);
    });
    it("rejects a non-strict nested object inside an array", () => {
      const schema = z.strictObject({
        title: z.string(),
        items: z.array(z.object({ name: z.string() })),
      });
      const view: ViewConfig = {
        collection: { default_layout: "table", table: { columns: [{ field: "data.title" }] } },
        detail: { header: { title: "data.title" }, layout: "one_column", main: [] },
      };
      const issues = lintPack(samplePack({ schema, view }));
      expect(issues.map((i) => [i.rule, i.path])).toEqual([["strict_schema", "/properties/items/items"]]);
    });
    it("reports schemas that cannot be expressed as JSON Schema", () => {
      const schema = z.strictObject({ title: z.string(), when: z.date() });
      expect(rules(samplePack({ schema }))).toContain("strict_schema");
    });
  });
});

describe("definePack", () => {
  it("returns a frozen pack", () => {
    const pack = definePack(samplePack({ view: structuredClone(sampleView) }));
    expect(Object.isFrozen(pack)).toBe(true);
    expect(Object.isFrozen(pack.view.detail.main)).toBe(true);
    expect(Object.isFrozen(pack.identityFields)).toBe(true);
    expect(pack.schema.safeParse({ title: "x" }).success).toBe(true);
  });

  it("throws PackLintError listing the issues", () => {
    expect(() => definePack(samplePack({ titleField: "nope" }))).toThrow(PackLintError);
    try {
      definePack(samplePack({ titleField: "nope" }));
    } catch (error) {
      expect((error as PackLintError).issues.map((i) => i.rule)).toEqual(["identity"]);
      expect((error as PackLintError).message).toContain("titleField");
    }
  });
});

describe("createPackRegistry", () => {
  const a = samplePack();
  const b = samplePack({ type: "other" });

  it("lists, gets and requires packs", () => {
    const registry = createPackRegistry([a, b]);
    expect(registry.list().map((p) => p.type)).toEqual(["sample", "other"]);
    expect(registry.get("other")).toBe(b);
    expect(registry.get("nope")).toBeUndefined();
    expect(registry.require("sample")).toBe(a);
    expect(() => registry.require("nope")).toThrow(UnknownPackError);
  });

  it("rejects duplicate types", () => {
    expect(() => createPackRegistry([a, samplePack()])).toThrow(DuplicatePackError);
  });

  it("produces a cached, strict, agent-facing JSON Schema with descriptions", () => {
    const schema = z.strictObject({
      title: z.string().describe("The title"),
      tags: z.array(z.string()).default([]),
    });
    const registry = createPackRegistry([samplePack({ schema, view: sampleViewForTitleOnly() })]);
    const json = registry.jsonSchema("sample");
    expect(registry.jsonSchema("sample")).toBe(json);
    expect(json).toMatchObject({
      type: "object",
      additionalProperties: false,
      required: ["title"],
      properties: { title: { type: "string", description: "The title" }, tags: { default: [] } },
    });
    expect(() => registry.jsonSchema("nope")).toThrow(UnknownPackError);
  });
});

function sampleViewForTitleOnly(): ViewConfig {
  return {
    collection: { default_layout: "table", table: { columns: [{ field: "data.title" }] } },
    detail: { header: { title: "data.title" }, layout: "one_column", main: [] },
  };
}

describe("upcast", () => {
  const pack = {
    type: "sample",
    version: 3,
    migrations: {
      1: (d: unknown) => ({ ...(d as object), v2: true }),
      2: (d: unknown) => ({ ...(d as object), v3: true }),
    },
  };

  it("applies migrations sequentially from the stored version", () => {
    expect(upcast(pack, { a: 1 }, 1)).toEqual({ data: { a: 1, v2: true, v3: true }, version: 3 });
    expect(upcast(pack, { a: 1 }, 2)).toEqual({ data: { a: 1, v3: true }, version: 3 });
  });

  it("is a no-op at the current version", () => {
    const data = { a: 1 };
    expect(upcast(pack, data, 3)).toEqual({ data, version: 3 });
  });

  it("throws when a step is missing", () => {
    expect(() => upcast({ ...pack, migrations: { 1: pack.migrations[1] } }, {}, 1)).toThrow(
      MissingMigrationError,
    );
  });

  it("throws for versions newer than the pack or invalid", () => {
    expect(() => upcast(pack, {}, 4)).toThrow();
    expect(() => upcast(pack, {}, 0)).toThrow();
  });
});

describe("redesign pass additions (spec 01, 2026-12-07)", () => {
  it("a full use of strip, signals, sections, servings, note, icons, empty and follow_along lints clean", () => {
    const pack = withView((v) => {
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
          empty: "None yet.",
        },
        { type: "markdown", title: "Notes", field: "data.notes", style: "note" },
      ];
      const list = v.detail.sidebar?.[0];
      if (list?.type === "checklist") list.servings_field = "data.rating";
    });
    expect(lintPack(pack)).toEqual([]);
  });

  it("field refs in sections, strip signals and servings_field are checked like any other", () => {
    const issues = lintPack(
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
    const noScale = lintPack(
      withView((v) => {
        const list = v.detail.sidebar?.[0];
        if (list?.type === "checklist") {
          list.scalable = false;
          list.servings_field = "data.rating";
        }
      }),
    );
    expect(noScale.map((i) => i.rule)).toContain("view_schema");
    const oneColumn = lintPack(
      withView((v) => {
        v.detail.layout = "one_column";
        delete v.detail.sidebar;
        v.detail.sidebar_title = "Nope";
      }),
    );
    expect(oneColumn.map((i) => i.path)).toContain("view/detail/sidebar_position");
  });
});

describe("follow-ups and contact additions (spec 01, 2026-12-07)", () => {
  it("latest_date, open_item, context, highlights, checklist due_key and links lint clean when the fields fit", () => {
    const pack = withView((v) => {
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
    expect(lintPack(pack)).toEqual([]);
  });

  it("checks the new rules' fields, item keys and types", () => {
    const issues = lintPack(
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

describe("list block (articles, 2026-12-10)", () => {
  it("lints clean for a list of strings and for objects with string label and note keys", () => {
    const pack = withView((v) => {
      v.detail.main = [
        ...v.detail.main,
        { type: "list", title: "Points", field: "data.tags" },
        { type: "list", field: "data.events", label_key: "summary", note_key: "channel", style: "quote" },
      ];
    });
    expect(lintPack(pack)).toEqual([]);
  });

  it("checks the field's type and the item keys", () => {
    const issues = lintPack(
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
    const issues = lintPack(
      withView((v) => {
        v.detail.main = [...v.detail.main, { type: "list", field: "data.tags", note_key: "x" }];
      }),
    );
    expect(issues.map((i) => i.rule)).toContain("view_schema");
  });
});

describe("excerpt card element (articles, 2026-12-10)", () => {
  it("needs a string field", () => {
    const ok = withView((v) => {
      v.collection.cards?.body.push({ type: "excerpt", field: "data.notes", lines: 3 });
    });
    expect(lintPack(ok)).toEqual([]);
    const issues = lintPack(
      withView((v) => {
        v.collection.cards?.body.push({ type: "excerpt", field: "data.tags" });
      }),
    );
    expect(issues.map((i) => [i.rule, i.path])).toEqual([
      ["field_type", "view/collection/cards/body/2/field"],
    ]);
  });
});

describe("links in a view (2026-12-21)", () => {
  it("may be a table column (shown by name), but no other field element", () => {
    const column = withView((v) => {
      v.collection.table?.columns.push({ field: "data.related", label: "Connected" });
    });
    expect(lintPack(column)).toEqual([]);
    const badge = withView((v) => {
      v.collection.cards?.body.push({ type: "badge_list", field: "data.related" });
    });
    expect(lintPack(badge).map((i) => i.rule)).toContain("related");
  });
});
