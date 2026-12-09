// Form layout in ViewConfig (forms redesign, spec 01 "Addition (2026-12-07): form layout").
import { describe, expect, it } from "vitest";
import { lintPack, resolveViewConfig, type ViewConfig, viewConfigSchema } from "../src/index.ts";
import { samplePack, sampleView } from "./fixtures/sample-pack.ts";

const withForm = (form: ViewConfig["form"]) => samplePack({ view: { ...structuredClone(sampleView), form } });
const issues = (form: ViewConfig["form"]) => lintPack(withForm(form)).map((i) => [i.rule, i.path, i.message]);

describe("form layout", () => {
  it("a layout that names some fields, with essentials holding the required ones, lints clean", () => {
    expect(
      lintPack(
        withForm({
          noun: "thing",
          sections: [
            { title: "Basics", fields: ["data.title", "data.tags"], essential: true },
            { title: "Nutrition", description: "Per serving.", fields: ["data.macros"], collapsed: true },
          ],
        }),
      ),
    ).toEqual([]);
  });

  it("unknown fields are field_ref errors at their form path", () => {
    expect(issues({ sections: [{ title: "Basics", fields: ["data.title", "data.nope"] }] })).toEqual([
      ["field_ref", "view/form/sections/0/fields/1", '"data.nope" does not exist in the pack schema'],
    ]);
  });

  it("a field in two sections, a nested field and a repeated title are view_schema errors", () => {
    const found = issues({
      sections: [
        { title: "Basics", fields: ["data.title", "data.macros.calories"] },
        { title: "basics", fields: ["data.title"] },
      ],
    });
    expect(found).toContainEqual([
      "view_schema",
      "view/form/sections/0/fields/1",
      'form fields are top-level keys ("data.x"), got "data.macros.calories"',
    ]);
    expect(found).toContainEqual([
      "view_schema",
      "view/form/sections/1/fields/0",
      '"data.title" is in more than one form section',
    ]);
    expect(found).toContainEqual([
      "view_schema",
      "view/form/sections/1/title",
      'form section "basics" appears twice',
    ]);
  });

  it("rule 7: with essential sections, every required field must be in one", () => {
    expect(
      issues({
        sections: [
          { title: "Extras", fields: ["data.tags"], essential: true },
          { title: "Name", fields: ["data.title"] },
        ],
      }),
    ).toEqual([
      ["form", "view/form/sections", 'required field "title" must be in an essential form section'],
    ]);
    // Without any essential section the quick form shows everything: no rule.
    expect(issues({ sections: [{ title: "Name", fields: ["data.title"] }] })).toEqual([]);
  });

  it("rejects bad shapes: empty sections, a capitalised noun, unknown keys", () => {
    const bad = (form: unknown) =>
      viewConfigSchema.safeParse({ ...structuredClone(sampleView), form }).success;
    expect(bad({ sections: [] })).toBe(false);
    expect(bad({ sections: [{ title: "A", fields: [] }] })).toBe(false);
    expect(bad({ noun: "Person", sections: [{ title: "A", fields: ["data.title"] }] })).toBe(false);
    expect(bad({ sections: [{ title: "A", fields: ["data.title"], open: true }] })).toBe(false);
    expect(bad({ sections: [{ title: "A", fields: ["data.title"] }] })).toBe(true);
  });

  it("a user override can replace or remove the layout", () => {
    const base = {
      ...structuredClone(sampleView),
      form: { sections: [{ title: "A", fields: ["data.title"] }] },
    };
    const replaced = resolveViewConfig(base, {
      form: { sections: [{ title: "B", fields: ["data.notes"] }] },
    });
    expect(replaced.errors).toEqual([]);
    expect(replaced.view.form?.sections[0]?.title).toBe("B");
    expect(resolveViewConfig(base, { form: null }).view.form).toBeUndefined();
  });
});
