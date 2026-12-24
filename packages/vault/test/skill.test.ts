import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import * as z from "zod";
import { typeFileSchema } from "../src/type-file.ts";

/** Every word a type file may use, at any depth. */
function words(node: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(node)) for (const n of node) words(n, out);
  else if (node !== null && typeof node === "object") {
    const { properties, ...rest } = node as { properties?: Record<string, unknown> };
    for (const key of Object.keys(properties ?? {})) out.add(key);
    words(Object.values(properties ?? {}), out);
    words(Object.values(rest), out);
  }
  return out;
}

it("the skill names everything a type file can say", () => {
  const skill = readFileSync(resolve(import.meta.dirname, "../skill/SKILL.md"), "utf8");
  const missing = [...words(z.toJSONSchema(typeFileSchema, { io: "input" }))].filter(
    (w) => !new RegExp(`\\b${w}\\b`).test(skill),
  );
  expect(missing).toEqual([]);
});
