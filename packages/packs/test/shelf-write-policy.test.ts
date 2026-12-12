// The shelf skill tells assistants which updates apply directly and which wait in Suggestions.
// These pin those claims to the real write policy, so the skill cannot drift from it.
import { classifyUpdate } from "@core/domain";
import { describe, expect, it } from "vitest";
import { fixtures, shelfPack } from "../src/index.ts";

const saved = structuredClone(fixtures.shelf[0]) as Record<string, unknown>;
const additive = (patch: Record<string, unknown>) => classifyUpdate(saved, { ...saved, ...patch }).additive;

describe("shelf: what the skill says about updates matches the write policy", () => {
  it("appending a quote or tag is additive", () => {
    expect(additive({ quotes: [...(saved.quotes as unknown[]), { text: "A new line." }] })).toBe(true);
    expect(additive({ tags: [...(saved.tags as string[]), "new"] })).toBe(true);
  });

  it("filling an empty field is additive", () => {
    const listed = structuredClone(fixtures.shelf[1]) as Record<string, unknown>;
    expect(classifyUpdate(listed, { ...listed, rating: 4 }).additive).toBe(true);
    expect(classifyUpdate(listed, { ...listed, creator: "Mobius Digital" }).additive).toBe(true);
  });

  it("changing status or rating, or adding to existing thoughts, is staged", () => {
    const listed = structuredClone(fixtures.shelf[1]) as Record<string, unknown>;
    expect(classifyUpdate(listed, { ...listed, status: "finished" }).additive).toBe(false);
    expect(additive({ rating: 4 })).toBe(false);
    expect(additive({ thoughts: `${saved.thoughts as string}\n\nMore.` })).toBe(false);
  });

  it("the skill states each of these", () => {
    expect(shelfPack.skill).toMatch(/Appending to a list \(every existing item kept\) is additive/);
    expect(shelfPack.skill).toMatch(/Filling an empty field is additive/);
    expect(shelfPack.skill).toMatch(/Changing a value that is already there is staged/);
  });
});
