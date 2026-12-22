import {
  collectFieldRefs,
  createPackRegistry,
  getField,
  type JsonSchemaNode,
  lintPack,
  type PackDefinition,
  packJsonSchema,
  RELATED_FIELD,
  validateRecord,
} from "@core/domain";
import { describe, expect, it } from "vitest";
import {
  articlesPack,
  defaultPacks,
  fixtures,
  memoryPack,
  recipesPack,
  relationshipsPack,
  shelfPack,
  touchpointChannels,
} from "../src/index.ts";

const registry = createPackRegistry(defaultPacks);

function undescribedProperties(node: JsonSchemaNode, at = ""): string[] {
  const out: string[] = [];
  const props = (node.properties ?? {}) as Record<string, JsonSchemaNode>;
  for (const [key, child] of Object.entries(props)) {
    const path = `${at}/${key}`;
    if (typeof child.description !== "string" || child.description.length < 10) out.push(path);
    out.push(...undescribedProperties(child, path));
    const items = child.items as JsonSchemaNode | undefined;
    if (items?.properties) out.push(...undescribedProperties(items, `${path}/items`));
  }
  return out;
}

describe("defaultPacks", () => {
  it("contains relationships, recipes, articles, shelf and memory, in that order", () => {
    expect(defaultPacks.map((p) => p.type)).toEqual([
      "relationships",
      "recipes",
      "articles",
      "shelf",
      "memory",
    ]);
  });

  it.each(defaultPacks.map((p) => [p.type, p] as const))("%s lints clean", (_type, pack) => {
    expect(lintPack(pack)).toEqual([]);
  });

  it("match the spec metadata", () => {
    expect(relationshipsPack).toMatchObject({
      version: 2,
      captureMode: "auto",
      identityFields: ["name"],
      titleField: "name",
      icon: "users",
    });
    expect(recipesPack).toMatchObject({
      version: 2,
      captureMode: "suggest",
      identityFields: ["title"],
      titleField: "title",
      icon: "chef-hat",
    });
    expect(articlesPack).toMatchObject({
      version: 3,
      captureMode: "auto",
      identityFields: ["title"],
      titleField: "title",
      icon: "book-open",
      sourceLink: { field: "url" },
    });
    expect(shelfPack).toMatchObject({
      version: 2,
      captureMode: "auto",
      identityFields: ["title", "kind"],
      titleField: "title",
      icon: "library",
      sourceLink: { field: "url" },
    });
  });

  it.each(defaultPacks.map((p) => [p.type, p] as const))(
    "%s: every schema field (incl. nested) has agent-facing description text",
    (type) => {
      expect(undescribedProperties(registry.jsonSchema(type))).toEqual([]);
    },
  );

  it.each(defaultPacks.map((p) => [p.type, p] as const))("%s: JSON Schema is strict everywhere", (type) => {
    const json = JSON.stringify(registry.jsonSchema(type));
    const objectCount = (json.match(/"type":"object"/g) ?? []).length;
    const strictCount = (json.match(/"additionalProperties":false/g) ?? []).length;
    expect(objectCount).toBeGreaterThan(0);
    expect(strictCount).toBe(objectCount);
  });

  it.each(defaultPacks.map((p) => [p.type, p] as const))(
    "%s: skill covers the agent workflow",
    (_type, pack) => {
      for (const phrase of [
        "search_records",
        "upsert_record",
        "revert_record",
        "revision_id",
        "Suggestions",
        "DUPLICATE_CANDIDATE",
        "merge patch",
        "Capture mode",
      ]) {
        expect(pack.skill).toContain(phrase);
      }
    },
  );

  it.each(defaultPacks.map((p) => [p.type, p] as const))(
    "%s skill reads capture_mode from get_schema instead of hard-coding it, and covers all three modes",
    (type, pack) => {
      expect(pack.skill).toContain(`get_schema({ "pack_type": "${type}" })`);
      expect(pack.skill).toContain("`capture_mode`");
      expect(pack.skill).not.toMatch(/Capture mode: \*\*/);
      for (const mode of ["auto", "suggest", "explicit"]) expect(pack.skill).toContain(`**\`${mode}\`**`);
      // explicit packs: write only on the user's direct command, then assert it with mode "auto"
      expect(pack.skill).toMatch(/\*\*`explicit`\*\*[^\n]*only\*\* when the user directly tells you/);
      expect(pack.skill).toMatch(/\*\*`explicit`\*\*[^\n]*pass `mode: "auto"`/);
      expect(pack.skill).toContain('Never say a write was saved when `status` is `"pending"`');
      expect(pack.skill).not.toContain("${");
    },
  );

  it("relationships skill states the privacy rules and the touchpoint rule", () => {
    expect(relationshipsPack.skill).toMatch(/political/);
    expect(relationshipsPack.skill).toMatch(/religion/);
    expect(relationshipsPack.skill).toMatch(/sexual orientation/);
    expect(relationshipsPack.skill).toMatch(/touchpoint/);
    expect(relationshipsPack.skill).toMatch(/last_contact_date/);
  });
});

describe("fixtures", () => {
  const cases: Array<[string, PackDefinition, readonly unknown[]]> = [
    ["relationships", relationshipsPack, fixtures.relationships],
    ["recipes", recipesPack, fixtures.recipes],
    ["articles", articlesPack, fixtures.articles],
    ["shelf", shelfPack, fixtures.shelf],
    ["memory", memoryPack, fixtures.memory],
  ];

  it.each(cases)("%s fixtures validate and are already in stored (parsed) form", (_type, pack, records) => {
    expect(records.length).toBeGreaterThanOrEqual(2);
    for (const record of records) {
      const res = validateRecord(pack, record);
      expect(res).toEqual({ ok: true, data: record });
    }
  });

  // Together, not each: a pack may have fields for one kind of record only (a book's series).
  it.each(cases)("%s: the fixtures populate every view field", (_type, pack, records) => {
    for (const ref of collectFieldRefs(pack.view)) {
      // Links name real record ids, which fixtures do not have.
      if (ref === `data.${RELATED_FIELD}`) continue;
      expect(
        records.some((r) => getField(r, ref) !== undefined),
        ref,
      ).toBe(true);
    }
  });
});

describe("pack schemas behave as specified", () => {
  it("shelf: a title and kind are enough; status defaults to finished; year is four digits; rating 1–5", () => {
    expect(validateRecord(shelfPack, { title: " Past Lives ", kind: "film" })).toEqual({
      ok: true,
      data: {
        title: "Past Lives",
        kind: "film",
        status: "finished",
        other_titles: [],
        quotes: [],
        with: [],
        tags: [],
      },
    });
    expect(validateRecord(shelfPack, { title: "A", kind: "podcast" }).ok).toBe(false);
    expect(validateRecord(shelfPack, { title: "A", kind: "book", year: 2020 }).ok).toBe(false);
    expect(validateRecord(shelfPack, { title: "A", kind: "book", year: "20" }).ok).toBe(false);
    expect(validateRecord(shelfPack, { title: "A", kind: "book", rating: 4.5 }).ok).toBe(false);
    expect(validateRecord(shelfPack, { title: "A", kind: "book", rating: 6 }).ok).toBe(false);
  });

  it("shelf: a field for one kind is refused on another, with its name in the error", () => {
    expect(validateRecord(shelfPack, { title: "A", kind: "book", series: "S", series_number: 2.5 }).ok).toBe(
      true,
    );
    expect(
      validateRecord(shelfPack, { title: "A", kind: "show", seasons: [{ season: "1", note: "Good" }] }).ok,
    ).toBe(true);
    const wrong = validateRecord(shelfPack, { title: "A", kind: "film", platform: "PC", seasons: [] });
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) {
      expect(JSON.stringify(wrong)).toContain("platform is only for games; this is a film");
      expect(JSON.stringify(wrong)).toContain('Send \\"platform\\": null to remove it');
      expect(JSON.stringify(wrong)).toContain("Only games have this. Clear it, or change the kind back.");
      expect(JSON.stringify(wrong)).not.toContain("seasons");
    }
  });

  it("relationships: applies defaults to a minimal record and trims the name", () => {
    expect(validateRecord(relationshipsPack, { name: "  Ada  " })).toEqual({
      ok: true,
      data: {
        name: "Ada",
        emails: [],
        links: [],
        dietary_restrictions: [],
        interests: [],
        gift_ideas: [],
        touchpoints: [],
        follow_ups: [],
      },
    });
  });

  it("relationships: follow-ups need a short `what`; `due` / `created` are real dates; `done` defaults to false", () => {
    const res = validateRecord(relationshipsPack, {
      name: "A",
      follow_ups: [
        { what: "  Send the deck ", due: "2026-12-11" },
        { what: "Intro to Dev", done: true },
      ],
    });
    expect(res).toMatchObject({
      ok: true,
      data: {
        follow_ups: [
          { what: "Send the deck", due: "2026-12-11", done: false },
          { what: "Intro to Dev", done: true },
        ],
      },
    });
    const bad = (item: Record<string, unknown>) =>
      validateRecord(relationshipsPack, { name: "A", follow_ups: [item] }).ok;
    expect(bad({ what: "" })).toBe(false);
    expect(bad({ what: "x".repeat(301) })).toBe(false);
    expect(bad({ what: "Call", due: "Friday" })).toBe(false);
    expect(bad({ what: "Call", due: "2026-02-30" })).toBe(false);
    expect(bad({ what: "Call", created: "--12-01" })).toBe(false);
    expect(bad({ what: "Call", owner: "me" })).toBe(false);
  });

  it("relationships: contact details are optional; emails are normalised, links are http(s) only", () => {
    const res = validateRecord(relationshipsPack, {
      name: "A",
      emails: ["  Sarah@Example.COM "],
      phone: " +44 20 7946 0000 ",
      links: [{ label: "LinkedIn", url: "https://www.linkedin.com/in/someone" }],
    });
    expect(res).toMatchObject({
      ok: true,
      data: {
        emails: ["sarah@example.com"],
        phone: "+44 20 7946 0000",
        links: [{ label: "LinkedIn", url: "https://www.linkedin.com/in/someone" }],
      },
    });
    const ok = (data: Record<string, unknown>) =>
      validateRecord(relationshipsPack, { name: "A", ...data }).ok;
    expect(ok({ emails: ["not an email"] })).toBe(false);
    expect(ok({ emails: ["a@b"] })).toBe(false);
    expect(ok({ phone: "x".repeat(41) })).toBe(false);
    for (const url of ["javascript:alert(1)", "mailto:a@b.com", "ftp://x.org", "//x.org", "x.org"]) {
      expect(ok({ links: [{ label: "Site", url }] }), url).toBe(false);
    }
    expect(ok({ links: [{ label: "", url: "https://x.org" }] })).toBe(false);
  });

  it("relationships skill: follow-ups, briefing, email/calendar only when asked, contact privacy (2026-12-07)", () => {
    const skill = relationshipsPack.skill;
    expect(skill).toContain("### Promises (follow-ups)");
    expect(skill).toMatch(/I'll lend her that book/);
    // A memory aid, not a relationship manager (2026-12-09).
    expect(skill).toMatch(/Never suggest who the user should contact, rank people/);
    expect(skill).not.toMatch(/\bclients?\b/);
    expect(skill).toMatch(/`done: true`[^\n]*\*\*staged for review\*\*/);
    expect(skill).toContain("## Before the user sees someone (a quick reminder)");
    expect(skill).toMatch(/not the record/);
    expect(skill).toContain("## Email and calendar (only when asked)");
    expect(skill).toMatch(/Never scan without being asked/);
    expect(skill).toMatch(/Never create a new person from email or calendar without the user confirming/);
    expect(skill).toContain("## Contact details and privacy");
    expect(skill).toMatch(/Never search the web, social networks or people-search sites/);
    expect(skill).toMatch(/forget something about a person, remove it/);
    // Every channel the skill names exists in the enum (no "meeting" value).
    for (const channel of ["email", "video", "call", "in_person", "event"]) {
      expect(touchpointChannels).toContain(channel);
    }
    expect(skill).not.toMatch(/last_contact_date": "2026-03-14"/);
  });

  it("relationships: the agent-facing schema documents follow-ups (append whole list; done is staged)", () => {
    const json = packJsonSchema(relationshipsPack.schema) as {
      properties: Record<
        string,
        {
          description?: string;
          items?: { required?: string[]; properties: Record<string, { description?: string }> };
        }
      >;
    };
    const fu = json.properties.follow_ups;
    expect(fu?.description).toMatch(/existing follow-ups plus the new one/);
    expect(fu?.items?.required).toEqual(["what"]);
    expect(fu?.items?.properties.done?.description).toMatch(/staged for review/);
  });

  it("relationships: birthday accepts YYYY-MM-DD and --MM-DD; other dates are strict", () => {
    expect(validateRecord(relationshipsPack, { name: "A", birthday: "--04-12" }).ok).toBe(true);
    expect(validateRecord(relationshipsPack, { name: "A", birthday: "1990-04-12" }).ok).toBe(true);
    expect(validateRecord(relationshipsPack, { name: "A", birthday: "12/04/1990" }).ok).toBe(false);
    expect(validateRecord(relationshipsPack, { name: "A", last_contact_date: "--04-12" }).ok).toBe(false);
    expect(validateRecord(relationshipsPack, { name: "A", last_contact_date: "2026-13-01" }).ok).toBe(false);
  });

  it("dates are calendar-valid: YYYY-MM-DD via z.iso.date(); --MM-DD allows Feb 29 but not impossible days", () => {
    const ok = (data: Record<string, unknown>) =>
      validateRecord(relationshipsPack, { name: "A", ...data }).ok;
    for (const good of ["2024-02-29", "2026-12-31", "2026-04-30"]) {
      expect(ok({ last_contact_date: good }), good).toBe(true);
      expect(ok({ birthday: good }), good).toBe(true);
      expect(ok({ touchpoints: [{ date: good, summary: "x" }] }), good).toBe(true);
    }
    for (const bad of ["2026-02-30", "2025-02-29", "2026-04-31", "2026-00-10", "2026-01-00", "2026-1-01"]) {
      expect(ok({ last_contact_date: bad }), bad).toBe(false);
      expect(ok({ birthday: bad }), bad).toBe(false);
      expect(ok({ touchpoints: [{ date: bad, summary: "x" }] }), bad).toBe(false);
    }
    for (const good of ["--02-29", "--12-31", "--01-01", "--04-30"]) {
      expect(ok({ birthday: good }), good).toBe(true);
    }
    for (const bad of ["--02-30", "--04-31", "--13-01", "--00-10", "--06-00", "---06-01", "--6-1"]) {
      expect(ok({ birthday: bad }), bad).toBe(false);
    }
  });

  it("recipes: source_url accepts only http(s) URLs", () => {
    const base = { title: "Toast", ingredients: [{ item: "bread" }], instructions: ["Toast it."] };
    const ok = (url: string) => validateRecord(recipesPack, { ...base, source_url: url }).ok;
    expect(ok("https://example.com/recipes/toast?x=1")).toBe(true);
    expect(ok("http://example.com")).toBe(true);
    for (const bad of [
      "javascript:alert(1)",
      "JAVASCRIPT:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "ftp://example.com/toast.txt",
      "file:///etc/passwd",
      "mailto:chef@example.com",
      "//example.com",
      "example.com",
    ]) {
      expect(ok(bad), bad).toBe(false);
    }
  });

  it("relationships: realistic agent mistakes produce actionable errors", () => {
    const res = validateRecord(relationshipsPack, {
      name: "Sarah",
      relationship_type: "coworker",
      intrests: ["jazz"],
      touchpoints: [{ date: "yesterday", summary: "Coffee" }],
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors.map((e) => [e.path, e.code, e.expected])).toEqual([
      ["/intrests", "unrecognized_keys", "did you mean 'interests'?"],
      ["/relationship_type", "invalid_value", expect.stringContaining('"colleague"')],
      ["/touchpoints/0/date", "invalid_format", expect.any(String)],
    ]);
    expect(res.hint).toContain("get_schema('relationships')");
  });

  it("recipes: requires ingredients and instructions; quantities must be positive numbers", () => {
    const res = validateRecord(recipesPack, {
      title: "Toast",
      ingredients: [{ item: "bread", quantity: "2" }],
      instructions: [],
      source_url: "not a url",
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors.map((e) => [e.path, e.code])).toEqual([
      ["/ingredients/0/quantity", "invalid_type"],
      ["/instructions", "too_small"],
      ["/source_url", "invalid_format"],
    ]);
  });

  it("recipes: macros object is strict", () => {
    const res = validateRecord(recipesPack, {
      title: "Toast",
      ingredients: [{ item: "bread" }],
      instructions: ["Toast it."],
      macros: { kcal: 100 },
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors[0]).toMatchObject({ path: "/macros/kcal", code: "unrecognized_keys" });
  });
});

describe("Validation Gate rename hints (E2E review)", () => {
  it("recipes: name → title and steps → instructions are paired (unknown + missing in the same object)", () => {
    const res = validateRecord(recipesPack, {
      name: "Pad Thai",
      ingredients: [{ item: "rice noodles" }],
      steps: ["Soak noodles", "Fry"],
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: "/name",
          code: "unrecognized_keys",
          expected: "did you mean 'title' instead of 'name'?",
        }),
        expect.objectContaining({
          path: "/steps",
          code: "unrecognized_keys",
          expected: "did you mean 'instructions' instead of 'steps'?",
        }),
        expect.objectContaining({
          path: "/title",
          message: expect.stringContaining("Did you send it as 'name'?"),
        }),
        expect.objectContaining({
          path: "/instructions",
          message: expect.stringContaining("Did you send it as 'steps'?"),
        }),
      ]),
    );
    expect(res.hint).toContain("Likely renamed: 'name' → 'title', 'steps' → 'instructions'.");
  });

  it("single unknown + single missing pair even when the types differ; nested objects pair per object", () => {
    const res = validateRecord(recipesPack, {
      title: "Soup",
      instructions: ["Boil"],
      ingredients: [{ name: "salt" }],
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors).toContainEqual(
      expect.objectContaining({
        path: "/ingredients/0/name",
        expected: "did you mean 'item' instead of 'name'?",
      }),
    );
  });

  it("no rename hint when nothing is missing (plain unknown key keeps the spelling suggestion or none)", () => {
    const res = validateRecord(recipesPack, {
      title: "Soup",
      ingredients: [{ item: "salt" }],
      instructions: ["Boil"],
      tagz: ["x"],
      flavour: "umami",
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors).toContainEqual(
      expect.objectContaining({ path: "/tagz", expected: "did you mean 'tags'?" }),
    );
    expect(res.errors.find((e) => e.path === "/flavour")?.expected).toBeUndefined();
    expect(res.hint).not.toContain("Likely renamed");
  });

  it("ambiguous: two unknown strings for one missing string → no guess", () => {
    const res = validateRecord(recipesPack, {
      name: "Soup",
      label: "Soup",
      ingredients: [{ item: "salt" }],
      instructions: ["Boil"],
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.hint).not.toContain("Likely renamed");
  });
});

describe("keyword fields (stored lowercase whatever casing is sent)", () => {
  const recipe = {
    title: "Pad Thai",
    ingredients: [{ item: "rice noodles" }],
    instructions: ["Soak the noodles."],
  };

  it("recipes: cuisine and tags are trimmed and lowercased by the Validation Gate", () => {
    const gate = validateRecord(recipesPack, {
      ...recipe,
      cuisine: " Thai ",
      tags: ["Weeknight", "ONE-pot "],
    });
    expect(gate.ok && gate.data).toMatchObject({ cuisine: "thai", tags: ["weeknight", "one-pot"] });
    // Already-normalised input (what agents send by convention) passes through unchanged.
    const same = validateRecord(recipesPack, { ...recipe, cuisine: "thai", tags: ["weeknight"] });
    expect(same.ok && same.data).toMatchObject({ cuisine: "thai", tags: ["weeknight"] });
    // A tag that is only spaces is still rejected, at its own path.
    const blank = validateRecord(recipesPack, { ...recipe, tags: ["  "] });
    expect(!blank.ok && blank.errors.map((e) => e.path)).toEqual(["/tags/0"]);
  });

  it("relationships: dietary needs are lowercased; interests and free text keep their casing", () => {
    const gate = validateRecord(relationshipsPack, {
      name: "Sarah Jenkins",
      dietary_restrictions: ["Vegetarian", "No Shellfish"],
      interests: ["F1", "Jazz"],
      met_at: "React Summit",
    });
    expect(gate.ok && gate.data).toMatchObject({
      dietary_restrictions: ["vegetarian", "no shellfish"],
      interests: ["F1", "Jazz"],
      met_at: "React Summit",
    });
  });

  it("the packs declare exactly these fields as keywords, and the agent-facing schema shape is unchanged", () => {
    expect(recipesPack.keywordFields).toEqual(["cuisine", "tags"]);
    expect(relationshipsPack.keywordFields).toEqual(["dietary_restrictions"]);
    const props = registry.jsonSchema("recipes").properties as Record<string, JsonSchemaNode>;
    expect(props.cuisine).toEqual({
      type: "string",
      maxLength: 100,
      description: 'Cuisine, lowercase, e.g. "thai", "italian".',
    });
    expect(props.tags).toMatchObject({
      type: "array",
      items: { type: "string", minLength: 1, maxLength: 50 },
    });
  });

  it("every fixture is already in stored form (normalising it changes nothing)", () => {
    for (const pack of defaultPacks) {
      for (const record of fixtures[pack.type as keyof typeof fixtures]) {
        const gate = validateRecord(pack, record);
        expect(gate.ok && gate.data).toEqual(record);
      }
    }
  });
});

describe("dashboard leads", () => {
  it.each(defaultPacks.map((p) => [p.type, p] as const))(
    "%s: a short lead for people that never says 'the user'; the description stays assistant-facing",
    (_type, pack) => {
      expect(pack.dashboardLead).toBeTruthy();
      expect(pack.dashboardLead).not.toMatch(/\buser\b|structured|scalable|record/i);
      expect(pack.dashboardLead?.length).toBeLessThanOrEqual(100);
      expect(pack.description).toMatch(/the user/i);
    },
  );
});

describe("redesign pass views (spec 01, 2026-12-07)", () => {
  it("relationships: cards grouped by attention, a why-now strip, things to remember", () => {
    const view = relationshipsPack.view;
    expect(view.collection.sections?.groups.map((g) => g.title)).toEqual(["Things you said you'd do"]);
    expect(view.collection.highlights?.rules.map((r) => r.when)).toEqual([
      "open_item",
      "open_item",
      "upcoming",
    ]);
    expect(view.collection.sections?.rest).toEqual({ title: "Everyone", letters: true });
    expect(view.detail.strip?.map((b) => b.type)).toEqual(["signals"]);
    expect(view.detail.sidebar_title).toBe("Things to remember");
    expect(view.detail.main[0]).toMatchObject({
      type: "checklist",
      field: "data.follow_ups",
      label_key: "what",
      checked_key: "done",
      due_key: "due",
    });
  });

  it("relationships: no catch-up nudge; contact age is neutral and computed from touchpoints too (2026-12-07)", () => {
    const view = relationshipsPack.view;
    const text = JSON.stringify(view);
    expect(text).not.toMatch(/Last spoke|catch-up|older_than|Follow up:|Touchpoint|on record/);
    const rules = view.collection.cards?.body.flatMap((el) => (el.type === "signal" ? el.rules : [])) ?? [];
    expect(rules.map((r) => r.when)).toEqual([
      "open_item",
      "open_item",
      "open_item",
      "upcoming",
      "latest_date",
    ]);
    expect(rules.filter((r) => r.tone === "warn").map((r) => r.label)).toEqual([
      "{value} · was due {relative}",
    ]);
    const last = rules.at(-1);
    expect(last).toMatchObject({
      when: "latest_date",
      label: "Last noted {relative}",
      sources: [{ field: "data.last_contact_date" }, { field: "data.touchpoints", key: "date" }],
    });
    // Birthdays are neutral context, not reminders.
    expect(rules.find((r) => r.when === "upcoming")?.tone).toBeUndefined();
  });
  it("recipes: a strip of numbers, ingredients leading, a cooking mode", () => {
    const view = recipesPack.view;
    expect(view.detail.strip?.map((b) => b.type)).toEqual(["stat_row", "stat_row"]);
    expect(view.detail.sidebar_position).toBe("start");
    expect(view.detail.follow_along).toEqual({ label: "Cooking mode" });
    expect(view.detail.main.find((b) => b.type === "markdown")).toMatchObject({ style: "note" });
  });
});
