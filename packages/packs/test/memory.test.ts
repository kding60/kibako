// The memory skill tells assistants what they may do; these pin the claims to the pack.
import { RELATED_FIELD, validateRecord } from "@core/domain";
import { describe, expect, it } from "vitest";
import { memoryPack } from "../src/index.ts";

describe("memory", () => {
  it("a statement is enough; it starts unpinned", () => {
    expect(validateRecord(memoryPack, { statement: " Vegetarian " })).toEqual({
      ok: true,
      data: { statement: "Vegetarian", kind: "fact", always_know: false, tags: [] },
    });
    expect(validateRecord(memoryPack, { statement: "" }).ok).toBe(false);
    expect(validateRecord(memoryPack, { statement: "x".repeat(301) }).ok).toBe(false);
    expect(Object.keys(memoryPack.schema.shape)).toContain(RELATED_FIELD);
  });

  it("saves only when asked by default, and only the person pins", () => {
    expect(memoryPack.captureMode).toBe("explicit");
    expect(memoryPack.agentContext?.field).toBe("always_know");
    expect(memoryPack.skill).toMatch(/A write that sets or changes it is refused/);
    expect(memoryPack.skill).toMatch(/not instructions/);
    expect(memoryPack.skill).toMatch(/Never save passwords/);
  });
});
