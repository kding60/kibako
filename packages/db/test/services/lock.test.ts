/**
 * RecordRepo.lockById must issue `SELECT … FOR UPDATE` and the services must read through it.
 * PGlite has a single session and serializes transactions (its transaction mutex), so true
 * concurrent blocking cannot be demonstrated here; services.test.ts shows concurrent updates both
 * land and chain, and this file pins the SQL the services actually send.
 */
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runMigrations } from "../../src/migrate.ts";
import { DrizzleUnitOfWork } from "../../src/unit-of-work.ts";
import { agent, makeServices, user, value } from "./helpers.ts";

let pglite: PGlite;
let queries: string[];
let s: ReturnType<typeof makeServices>;
let uow: DrizzleUnitOfWork;
let alice: string;

beforeAll(async () => {
  pglite = await PGlite.create();
  await runMigrations({ pglite });
  queries = [];
  const db = drizzle({ client: pglite, logger: { logQuery: (q) => queries.push(q) } });
  uow = new DrizzleUnitOfWork(db);
  s = makeServices(uow);
  alice = randomUUID();
  await db.execute(sql`
    insert into "user" (id, name, email, email_verified, created_at, updated_at)
    values (${alice}, 'Alice', ${`${alice}@test.local`}, true, now(), now())`);
});
afterAll(async () => {
  await pglite.close();
});
beforeEach(() => {
  queries.length = 0;
});

const lockQueries = () => queries.filter((q) => /from "records".*for update$/is.test(q.trim()));

describe("lockById issues SELECT … FOR UPDATE", () => {
  it("in the repo", async () => {
    await uow.forTenant(alice, (r) => r.records.lockById(randomUUID()));
    expect(lockQueries()).toHaveLength(1);
  });

  it("on every service read-modify-write path, inside the tenant transaction", async () => {
    const rec = value(
      await s.records.upsert(alice, user, { packType: "relationships", data: { name: "Ann" } }),
    );
    expect(lockQueries()).toHaveLength(0); // a create has nothing to lock
    const staged = value(
      await s.records.upsert(alice, agent, {
        packType: "relationships",
        id: rec.recordId,
        data: { name: "Anne" },
      }),
    );
    const paths: [string, () => Promise<{ ok: boolean }>][] = [
      [
        "update",
        () =>
          s.records.upsert(alice, user, { packType: "relationships", id: rec.recordId, data: { role: "x" } }),
      ],
      ["approve", () => s.pending.approve(alice, user, staged.pendingChangeId as string)],
      ["revert", () => s.history.revert(alice, user, { recordId: rec.recordId })],
      ["archive", () => s.records.archive(alice, user, rec.recordId)],
      ["restore", () => s.records.restore(alice, user, rec.recordId)],
    ];
    for (const [name, run] of paths) {
      queries.length = 0;
      expect((await run()).ok, name).toBe(true);
      expect(lockQueries(), name).toHaveLength(1);
      // The lock is taken after the tenant role switch, i.e. inside the RLS-scoped transaction.
      const roleAt = queries.findIndex(
        (q) => q.includes("set_config('role', 'app_user', true)") || q.includes("set local role app_user"),
      );
      const lockAt = queries.findIndex((q) => /for update$/i.test(q.trim()));
      expect(roleAt, name).toBeGreaterThanOrEqual(0);
      expect(lockAt, name).toBeGreaterThan(roleAt);
    }
  });
});
