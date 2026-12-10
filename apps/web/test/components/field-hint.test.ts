import { packJsonSchema } from "@core/domain";
import { recipesPack, relationshipsPack } from "@core/packs";
import { describe, expect, it } from "vitest";
import {
  fieldHint,
  fieldKind,
  fieldLabel,
  fieldLabels,
  plainError,
  pointerLabel,
  singularLabel,
} from "@/lib/view-utils/schema-form";

describe("form labels and hints (display only)", () => {
  it("labels carry units and proper nouns instead of raw key suffixes", () => {
    expect(fieldLabel("prep_time_minutes")).toBe("Prep time (min)");
    expect(fieldLabel("protein_g")).toBe("Protein (g)");
    expect(fieldLabel("source_url")).toBe("Source URL");
    expect(fieldLabel("last_contact_date")).toBe("Last contact date");
    expect(fieldLabel("x", { title: "Custom" })).toBe("Custom");
    expect(fieldLabel("follow_ups")).toBe("Follow-ups");
    expect(singularLabel(fieldLabel("follow_ups"))).toBe("follow-up");
    expect(singularLabel("Ingredients")).toBe("ingredient");
    expect(singularLabel("Gift ideas")).toBe("gift idea");
  });

  it("hints drop assistant instructions and address the reader", () => {
    expect(
      fieldHint(
        'Full name as the user refers to the person, e.g. "Sarah Jenkins". Used to detect duplicates.',
      ),
    ).toBe("Full name as you refer to the person, e.g. “Sarah Jenkins”.");
    expect(
      fieldHint(
        'Short lowercase labels, e.g. ["vegetarian", "weeknight", "one-pot"]. Send the full list on update.',
      ),
    ).toBe("Short lowercase labels, e.g. vegetarian, weeknight, one-pot.");
    expect(fieldHint("Where the recipe came from (a real http(s) URL). Omit if unknown.")).toBe(
      "Where the recipe came from (a real http(s) URL).",
    );
    expect(fieldHint("The user's rating 1–5. Only set when the user gives one.")).toBe("Your rating 1–5.");
    expect(fieldHint('How the user knows this person. Use "other" rather than guessing.')).toBe(
      "How you know this person.",
    );
    expect(fieldHint("Send the full list.")).toBeUndefined();
    expect(fieldHint(undefined)).toBeUndefined();
  });

  it("no pack field hint still talks to the assistant", () => {
    const nodes: unknown[] = [packJsonSchema(relationshipsPack.schema), packJsonSchema(recipesPack.schema)];
    const hints: string[] = [];
    const walk = (n: unknown) => {
      if (n === null || typeof n !== "object") return;
      if (Array.isArray(n)) return n.forEach(walk);
      const o = n as Record<string, unknown>;
      const h = fieldHint(o.description);
      if (h) hints.push(h);
      Object.values(o).forEach(walk);
    };
    nodes.forEach(walk);
    expect(hints.length).toBeGreaterThan(10);
    for (const h of hints) expect(h).not.toMatch(/the user|send the|omit|\["/i);
  });

  it("pattern- and format-constrained strings are single-line inputs", () => {
    expect(fieldKind("birthday", { type: "string", pattern: "^x$" })).toMatchObject({ multiline: false });
    expect(fieldKind("source_url", { type: "string", format: "uri" })).toMatchObject({
      multiline: false,
      inputType: "url",
    });
  });

  it("the starter packs' own hints are written for people, one per editable field", () => {
    for (const pack of [relationshipsPack, recipesPack]) {
      const hints = pack.fieldHints ?? {};
      for (const [field, hint] of Object.entries(hints)) {
        expect(Object.keys(pack.schema.shape)).toContain(field);
        expect(hint).not.toMatch(/lowercase|YYYY|http|e\.g\.|the user|Omit|Send the/);
        expect(hint.endsWith(".")).toBe(true);
      }
    }
    expect(relationshipsPack.fieldHints?.birthday).toContain("--04-12");
    expect(recipesPack.fieldHints?.source_url).toBe("A link to where it came from.");
  });

  it("form errors drop the assistant-facing detail", () => {
    expect(plainError("Required field is missing (expected array).")).toBe("This is required.");
    expect(plainError("Invalid input (expected number). Did you send it as 'kcal'?")).toBe("Invalid input.");
    expect(plainError("Use an http:// or https:// URL")).toBe("Use an http:// or https:// URL");
  });
});

describe("pack field titles in diffs and the activity feed (2026-12-09)", () => {
  const labels = fieldLabels(packJsonSchema(relationshipsPack.schema));

  it("names People fields by their schema titles, not their keys", () => {
    expect(labels).toMatchObject({
      touchpoints: "Conversations",
      follow_ups: "Promises",
      relationship_type: "Relationship",
      last_contact_date: "Last caught up",
      name: "Name",
    });
  });

  it("pointerLabel uses the title for the top-level field only", () => {
    expect(pointerLabel("/touchpoints/2/summary", labels)).toBe("Conversations › 3 › Summary");
    expect(pointerLabel("/touchpoints")).toBe("Touchpoints");
    expect(pointerLabel("", labels)).toBe("Record");
  });
});
