import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, rowsOf, type TestDb } from "../src/testing/index.ts";
import { DrizzleUnitOfWork } from "../src/unit-of-work.ts";

describe("DrizzleUnitOfWork.batchForTenant", () => {
  let tdb: TestDb;
  let uow: DrizzleUnitOfWork;
  let alice: string;
  let bob: string;

  beforeAll(async () => {
    tdb = await createTestDb();
    uow = new DrizzleUnitOfWork(tdb.db);
    alice = await tdb.seedUser();
    bob = await tdb.seedUser();
  });

  afterAll(async () => {
    await tdb.close();
  });

  it("shares one transaction across nested forTenant calls for the same user", async () => {
    const beginCount = { n: 0 };
    const origTx = tdb.db.transaction.bind(tdb.db);
    tdb.db.transaction = ((...args: Parameters<typeof origTx>) => {
      beginCount.n += 1;
      return origTx(...args);
    }) as typeof tdb.db.transaction;

    try {
      await uow.batchForTenant(alice, async () => {
        await Promise.all([
          uow.forTenant(alice, (r) => r.packSettings.listAll()),
          uow.forTenant(alice, (r) => r.records.countsByPack()),
          uow.forTenant(alice, (r) => r.pending.countPending()),
        ]);
      });
      expect(beginCount.n).toBe(1);
    } finally {
      tdb.db.transaction = origTx;
    }
  });

  it("refuses writes inside a batch (nested forTenant shares the outer transaction) and writes nothing", async () => {
    const before = rowsOf<{ n: number }>(
      await tdb.ownerDb.execute(sql`select count(*)::int as n from user_settings`),
    )[0]?.n;
    await expect(
      uow.batchForTenant(alice, () =>
        uow.forTenant(alice, (r) => r.userSettings.update({ allowChatApprovals: true })),
      ),
    ).rejects.toThrow(/userSettings\.update is a write; batchForTenant is for reads only/);
    const after = rowsOf<{ n: number }>(
      await tdb.ownerDb.execute(sql`select count(*)::int as n from user_settings`),
    )[0]?.n;
    expect(after).toBe(before);
  });

  it("still allows writes outside a batch", async () => {
    const saved = await uow.forTenant(bob, (r) => r.userSettings.update({ allowChatApprovals: true }));
    expect(saved.allowChatApprovals).toBe(true);
  });

  it("refuses switching to a different userId inside an active batch", async () => {
    await expect(
      uow.batchForTenant(alice, () => uow.forTenant(bob, (r) => r.userSettings.get())),
    ).rejects.toThrow(/cannot switch tenant/i);
  });

  it("invalidates repos when the batch settles", async () => {
    let escaped: Parameters<Parameters<DrizzleUnitOfWork["forTenant"]>[1]>[0] | undefined;
    await uow.batchForTenant(alice, () =>
      uow.forTenant(alice, async (r) => {
        escaped = r;
        await r.packSettings.listAll();
      }),
    );
    await expect(escaped?.packSettings.listAll()).rejects.toThrow(/closed|escaped|transaction/i);
    // Sanity check the db is still healthy after the batch closes.
    const r = await tdb.ownerDb.execute(sql`select 1 as ok`);
    expect(rowsOf(r)).toHaveLength(1);
  });
});
