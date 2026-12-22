// Starter packs' form layouts (forms redesign, 2026-12-07).
import { RELATED_FIELD } from "@core/domain";
import { describe, expect, it } from "vitest";
import { defaultPacks } from "../src/index.ts";

describe("form layouts", () => {
  it.each(defaultPacks.map((p) => [p.type, p] as const))(
    "%s: every top-level field is in exactly one section, and the quick form has the required ones",
    (_type, pack) => {
      const form = pack.view.form;
      expect(form).toBeDefined();
      // Placed = in one section, or hidden on purpose (a value the person cannot type, e.g. a photo).
      const named = [...(form?.sections.flatMap((s) => s.fields) ?? []), ...(form?.hidden ?? [])].map((f) =>
        f.slice("data.".length),
      );
      // Links between records are edited on the record page, never in the form.
      const fields = Object.keys(pack.schema.shape).filter((k) => k !== RELATED_FIELD);
      expect([...named].sort()).toEqual(fields.sort());
      expect(new Set(named).size).toBe(named.length);
      const essential = new Set(
        form?.sections.filter((s) => s.essential).flatMap((s) => s.fields.map((f) => f.slice(5))) ?? [],
      );
      for (const [key, field] of Object.entries(pack.schema.shape)) {
        if (key === RELATED_FIELD) continue;
        if (!field.safeParse(undefined).success) expect(essential, key).toContain(key);
      }
    },
  );

  it("recipes show the photo (upload control, spec 07) in its own optional section; nothing is hidden", () => {
    const form = defaultPacks.find((p) => p.type === "recipes")?.view.form;
    expect(form?.hidden).toBeUndefined();
    expect(form?.sections.find((s) => s.fields.includes("data.photo"))).toEqual({
      title: "Photo",
      fields: ["data.photo"],
    });
    expect(defaultPacks.find((p) => p.type === "relationships")?.view.form?.hidden).toBeUndefined();
  });

  it("names a record in each pack", () => {
    expect(defaultPacks.map((p) => p.view.form?.noun)).toEqual([
      "person",
      "recipe",
      "article",
      "entry",
      "memory",
    ]);
  });
});
