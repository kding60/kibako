// HIDDEN PROBE T1 (PGlite + RLS + real packs). Copied to packages/db/test/services/zz-probe-t1.test.ts.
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

type LA = (
  u: string,
  i?: { limit?: number },
) => Promise<{ ok: boolean; value?: { items: { id: string }[] } }>;

describe("probe T1 listArchived on Postgres", () => {
  it("lists archived across packs, isolated per tenant", async () => {
    const alice = await t.seedUser();
    const bob = await t.seedUser();
    const p = value(
      await s.records.upsert(alice, user, { packType: "relationships", data: { name: "Dana" } }),
    );
    const r = value(
      await s.records.upsert(alice, user, {
        packType: "recipes",
        data: { title: "Soup", ingredients: [{ item: "leeks" }], instructions: ["Simmer."] },
      }),
    );
    value(
      await s.records.upsert(bob, user, {
        packType: "recipes",
        data: { title: "Bob soup", ingredients: [{ item: "leeks" }], instructions: ["Simmer."] },
      }),
    );
    value(await s.records.archive(alice, user, p.recordId));
    value(await s.records.archive(alice, user, r.recordId));
    const fn = (s.records as unknown as { listArchived: LA }).listArchived.bind(s.records);
    const a = await fn(alice);
    expect(a.ok).toBe(true);
    expect(new Set(a.value?.items.map((i) => i.id))).toEqual(new Set([p.recordId, r.recordId]));
    const b = await fn(bob);
    expect(b.value?.items).toEqual([]);
  });
});
