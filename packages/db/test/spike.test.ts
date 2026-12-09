/**
 * M0 spike (kept as living documentation): proves PGlite + pgvector + drizzle-orm/pglite support
 * everything the data layer (spec 02) relies on:
 *   a. CREATE EXTENSION vector + cosine-distance queries
 *   b. RLS with ENABLE + FORCE, exercised under `SET LOCAL ROLE app_user` inside a Drizzle
 *      transaction with a transaction-scoped `set_config('app.current_user_id', ..., true)`.
 */
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { sql } from "drizzle-orm";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SPIKE_SETUP_SQL } from "../spike/spike-schema.ts";

let client: PGlite;
let db: PgliteDatabase;

beforeAll(async () => {
  client = await PGlite.create({ extensions: { vector } });
  db = drizzle({ client });
  await client.exec(SPIKE_SETUP_SQL);
});

afterAll(async () => {
  await client.close();
});

/** The pattern M2's withTenant + test harness will use. */
function asTenant<T>(userId: string, fn: Parameters<typeof db.transaction<T>>[0]): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`set local role app_user`);
    await tx.execute(sql`select set_config('app.current_user_id', ${userId}, true)`);
    return fn(tx);
  });
}

describe("spike a: pgvector on PGlite", () => {
  it("creates the extension and orders by cosine distance", async () => {
    await db.execute(sql`
      insert into items (label, embedding) values
        ('x-axis', '[1,0,0]'), ('y-axis', '[0,1,0]'), ('mostly-x', '[0.9,0.1,0]')`);

    const query = "[1,0.05,0]";
    const res = await db.execute<{ label: string; score: number }>(sql`
      select label, 1 - (embedding <=> ${query}::vector) as score
      from items order by embedding <=> ${query}::vector limit 3`);

    expect(res.rows.map((r) => r.label)).toEqual(["x-axis", "mostly-x", "y-axis"]);
    expect(Number(res.rows[0]?.score)).toBeGreaterThan(0.99);

    const ext = await db.execute<{ extversion: string }>(
      sql`select extversion from pg_extension where extname = 'vector'`,
    );
    expect(ext.rows).toHaveLength(1);
  });

  it("supports an HNSW cosine index", async () => {
    await db.execute(
      sql`create index items_embedding_hnsw on items using hnsw (embedding vector_cosine_ops)`,
    );
    const idx = await db.execute(sql`select 1 from pg_indexes where indexname = 'items_embedding_hnsw'`);
    expect(idx.rows).toHaveLength(1);
  });
});

describe("spike b: RLS under SET LOCAL ROLE app_user in a drizzle transaction", () => {
  it("runs as app_user, which is NOSUPERUSER NOBYPASSRLS", async () => {
    const who = await asTenant("u1", async (tx) => {
      const r = await tx.execute<{ current_user: string; session_user: string }>(
        sql`select current_user, session_user`,
      );
      const role = await tx.execute<{ rolsuper: boolean; rolbypassrls: boolean }>(
        sql`select rolsuper, rolbypassrls from pg_roles where rolname = current_user`,
      );
      return { ...r.rows[0], ...role.rows[0] };
    });
    expect(who).toEqual({
      current_user: "app_user",
      session_user: "postgres",
      rolsuper: false,
      rolbypassrls: false,
    });
  });

  it("only shows the tenant's rows", async () => {
    const rows = await asTenant("u1", async (tx) => {
      const r = await tx.execute<{ user_id: string; body: string }>(
        sql`select user_id, body from notes order by id`,
      );
      return r.rows;
    });
    expect(rows.map((r) => r.user_id)).toEqual(["u1", "u1"]);
  });

  it("rejects inserting another tenant's row (WITH CHECK)", async () => {
    // drizzle-orm 0.45 wraps driver errors in DrizzleQueryError("Failed query: ...");
    // the Postgres error (message + SQLSTATE) is on `.cause`.
    const err = await asTenant("u1", (tx) =>
      tx.execute(sql`insert into notes (user_id, body) values ('u2', 'forged')`),
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    const cause = (err as Error).cause as { message: string; code?: string };
    expect(cause.message).toMatch(/row-level security/);
    expect(cause.code).toBe("42501");
  });

  it("allows inserting own rows", async () => {
    const count = await asTenant("u1", async (tx) => {
      await tx.execute(sql`insert into notes (user_id, body) values ('u1', 'own')`);
      const r = await tx.execute<{ n: number }>(sql`select count(*)::int as n from notes`);
      return r.rows[0]?.n;
    });
    expect(count).toBe(3);
  });

  it("cannot update/delete other tenants' rows (silently 0 rows)", async () => {
    const affected = await asTenant("u1", async (tx) => {
      const u = await tx.execute(sql`update notes set body = 'hacked' where user_id = 'u2'`);
      const d = await tx.execute(sql`delete from notes where user_id = 'u2'`);
      return [u.affectedRows, d.affectedRows];
    });
    expect(affected).toEqual([0, 0]);
  });

  it("sees zero rows when no tenant is set", async () => {
    const n = await db.transaction(async (tx) => {
      await tx.execute(sql`set local role app_user`);
      const r = await tx.execute<{ n: number }>(sql`select count(*)::int as n from notes`);
      return r.rows[0]?.n;
    });
    expect(n).toBe(0);
  });

  it("role and tenant setting are transaction-scoped (reset after commit)", async () => {
    await asTenant("u1", async () => undefined);
    const after = await db.execute<{ current_user: string; tenant: string | null }>(
      sql`select current_user, current_setting('app.current_user_id', true) as tenant`,
    );
    expect(after.rows[0]?.current_user).toBe("postgres");
    expect(after.rows[0]?.tenant ?? "").toBe("");
    // the owner (superuser) still sees everything, which is why tests must use app_user
    const all = await db.execute<{ n: number }>(sql`select count(*)::int as n from notes`);
    expect(all.rows[0]?.n).toBe(4);
  });

  it("rolls back role + writes when the transaction throws", async () => {
    await expect(
      asTenant("u2", async (tx) => {
        await tx.execute(sql`insert into notes (user_id, body) values ('u2', 'rolled back')`);
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    const n = await asTenant("u2", async (tx) => {
      const r = await tx.execute<{ n: number }>(sql`select count(*)::int as n from notes`);
      return r.rows[0]?.n;
    });
    expect(n).toBe(1);
  });
});
