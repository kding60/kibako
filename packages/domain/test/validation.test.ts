import { describe, expect, it } from "vitest";
import { z } from "zod";
import { MAX_GATE_ERRORS, validateRecord } from "../src/index.ts";
import { closestMatch, editDistance } from "../src/validation/edit-distance.ts";
import { samplePack } from "./fixtures/sample-pack.ts";

const pack = samplePack();

describe("validateRecord", () => {
  it("returns parsed data with defaults applied and strings trimmed", () => {
    const res = validateRecord(pack, { title: "  Soup  ", ingredients: [{ item: "salt" }] });
    expect(res).toEqual({
      ok: true,
      data: {
        title: "Soup",
        tags: [],
        done: false,
        ingredients: [{ item: "salt", have: false }],
        events: [],
      },
    });
  });

  it("reports nested array errors with JSON Pointer paths", () => {
    const res = validateRecord(pack, {
      title: "Soup",
      ingredients: [{ item: "a" }, { item: "b" }, { item: "c", quantity: -2 }],
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors).toEqual([
      expect.objectContaining({ path: "/ingredients/2/quantity", code: "too_small", expected: "> 0" }),
    ]);
  });

  it("reports missing and mistyped fields with expected/received", () => {
    const res = validateRecord(pack, { tags: "soup" });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors).toEqual([
      {
        path: "/tags",
        code: "invalid_type",
        message: expect.any(String),
        expected: "array",
        received: "string",
      },
      {
        path: "/title",
        code: "invalid_type",
        message: "Required field is missing (expected string).",
        expected: "string",
        received: "missing",
      },
    ]);
  });

  it("lists unknown keys with a did-you-mean suggestion (edit distance <= 2)", () => {
    const res = validateRecord(pack, {
      title: "Soup",
      tagz: ["x"],
      totally_unrelated: 1,
      ingredients: [{ item: "a", qty: 1, quantiy: 2 }],
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors).toEqual([
      expect.not.objectContaining({ expected: expect.anything() }),
      expect.objectContaining({
        path: "/ingredients/0/quantiy",
        code: "unrecognized_keys",
        expected: "did you mean 'quantity'?",
      }),
      expect.objectContaining({ path: "/tagz", code: "unrecognized_keys", expected: "did you mean 'tags'?" }),
      expect.not.objectContaining({ expected: expect.anything() }),
    ]);
    expect(res.errors.map((e) => e.path)).toEqual([
      "/ingredients/0/qty",
      "/ingredients/0/quantiy",
      "/tagz",
      "/totally_unrelated",
    ]);
  });

  it("describes enum and format errors", () => {
    const schema = z.strictObject({ kind: z.enum(["a", "b"]), url: z.url() });
    const res = validateRecord(samplePack({ schema }), { kind: "c", url: "not a url" });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors).toEqual([
      expect.objectContaining({
        path: "/kind",
        code: "invalid_value",
        expected: '"a" | "b"',
        received: '"c"',
      }),
      expect.objectContaining({ path: "/url", code: "invalid_format", received: '"not a url"' }),
    ]);
  });

  it("sorts errors by path (numeric segments numerically) and caps them at 20", () => {
    const ingredients = Array.from({ length: 30 }, () => ({ item: "" }));
    const res = validateRecord(pack, { title: "", ingredients, zz: 1 });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors).toHaveLength(MAX_GATE_ERRORS);
    expect(res.errors[0]?.path).toBe("/ingredients/0/item");
    expect(res.errors[2]?.path).toBe("/ingredients/2/item");
    expect(res.errors[10]?.path).toBe("/ingredients/10/item");
    expect(res.hint).toContain("32 errors in total");
  });

  it("gives a compact hint naming the pack", () => {
    const res = validateRecord(pack, { title: 5 });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.hint).toBe(
      "Fix the 1 listed field and call upsert_record again; call get_schema('sample') for the full contract.",
    );
  });

  it("rejects non-object data at the root pointer", () => {
    const res = validateRecord(pack, ["nope"]);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors[0]).toMatchObject({
      path: "",
      code: "invalid_type",
      expected: "object",
      received: "array",
    });
  });
});

describe("editDistance / closestMatch", () => {
  it("counts insertions, deletions, substitutions and transpositions", () => {
    expect(editDistance("tags", "tags")).toBe(0);
    expect(editDistance("tagz", "tags")).toBe(1);
    expect(editDistance("tgas", "tags")).toBe(1);
    expect(editDistance("tag", "tags")).toBe(1);
    expect(editDistance("kitten", "sitting")).toBe(3);
  });
  it("picks the closest candidate within the limit", () => {
    expect(closestMatch("titel", ["title", "tags"])).toBe("title");
    expect(closestMatch("Title", ["title"])).toBe("title");
    expect(closestMatch("description", ["title", "tags"])).toBeUndefined();
  });
});
