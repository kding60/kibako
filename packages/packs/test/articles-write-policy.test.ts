// The articles skill tells assistants which updates apply directly and which wait in Suggestions.
// These pin those claims to the real write policy, so the skill cannot drift from it.
import { classifyUpdate } from "@core/domain";
import { describe, expect, it } from "vitest";
import { articlesPack, fixtures } from "../src/index.ts";

const saved = structuredClone(fixtures.articles[0]) as Record<string, unknown>;
const additive = (patch: Record<string, unknown>) => classifyUpdate(saved, { ...saved, ...patch }).additive;

describe("articles: what the skill says about updates matches the write policy", () => {
  it("appending a key point, quote or tag is additive", () => {
    const points = saved.key_points as string[];
    const quotes = saved.quotes as unknown[];
    expect(additive({ key_points: [...points, "A new point."] })).toBe(true);
    expect(additive({ quotes: [...quotes, { text: "A new line." }] })).toBe(true);
    expect(additive({ tags: [...(saved.tags as string[]), "new"] })).toBe(true);
  });

  it("rewriting or dropping a point is staged", () => {
    const points = saved.key_points as string[];
    expect(additive({ key_points: points.slice(1) })).toBe(false);
    expect(additive({ key_points: ["Reworded.", ...points.slice(1)] })).toBe(false);
  });

  it("appending to existing notes is staged; filling empty notes is not", () => {
    expect(additive({ notes: `${saved.notes as string}\n- More.` })).toBe(false);
    const { notes: _drop, ...withoutNotes } = saved;
    expect(classifyUpdate(withoutNotes, { ...withoutNotes, notes: "First note." }).additive).toBe(true);
  });

  it("the skill states each of these", () => {
    expect(articlesPack.skill).toMatch(/Appending to a list \(every existing item kept\) is additive/);
    expect(articlesPack.skill).toMatch(/Changing text that is already there, even by appending, is staged/);
  });
});
