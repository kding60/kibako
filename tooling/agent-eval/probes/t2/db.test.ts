// HIDDEN PROBE T2 (PGlite + real packs). Copied to packages/db/test/services/zz-probe-t2.test.ts.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../../src/testing/index.ts";
import { makeServices, user, value } from "./helpers.ts";

let t: TestDb;
let s: ReturnType<typeof makeServices>;
beforeAll(async () => {
  t = await createTestDb();
  s = makeServices(t.uow);
});
afterAll(async () => t.close());
beforeEach(async () => t.reset());

type Dup = (
  u: string,
  a: unknown,
  id: string,
) => Promise<{ ok: boolean; value?: { recordId: string }; error?: { code: string } }>;

describe("probe T2 duplicate on Postgres", () => {
  it.each([
    [
      "recipes",
      { title: "Soup", tags: ["weeknight"], ingredients: [{ item: "leeks" }], instructions: ["Simmer."] },
      "title",
    ],
    ["relationships", { name: "Dana Ortiz", interests: ["jazz"] }, "name"],
  ] as const)("%s: duplicates twice with the title suffix", async (packType, data, titleField) => {
    const alice = await t.seedUser();
    const { recordId } = value(await s.records.upsert(alice, user, { packType, data: { ...data } }));
    const fn = (s.records as unknown as { duplicate: Dup }).duplicate.bind(s.records);
    const one = await fn(alice, user, recordId);
    const two = await fn(alice, user, recordId);
    expect([one.ok, two.ok, one.error?.code, two.error?.code]).toEqual([true, true, undefined, undefined]);
    const copy = value(await s.records.get(alice, one.value?.recordId ?? ""));
    expect(copy.data[titleField]).toBe(`${(data as Record<string, string>)[titleField]} (copy)`);
  });
});
