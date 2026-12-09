/**
 * M0 spike (c): can @electric-sql/pglite-socket serve a node-postgres Pool well enough to back
 * `pnpm db:dev`? Run with: pnpm --filter @core/db spike:socket
 *
 * Checks, each printed as PASS/FAIL/INFO:
 *  1. >1 concurrent pooled connections can be opened and held.
 *  2. Logging in as user=app_user: what are current_user / session_user? (PGlite is one session.)
 *  3. Transaction pinning: while conn A is inside BEGIN..COMMIT, conn B's query waits.
 *  4. Concurrent parameterized (extended protocol) queries from many conns return correct rows.
 *  5. Concurrent tenant transactions (SET LOCAL ROLE + set_config(..., true)) stay isolated.
 *  6. Session-level SET ROLE / set_config(..., false) leaks across connections.
 *  7. drizzle-orm/node-postgres transaction over the socket.
 */
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { SPIKE_SETUP_SQL } from "./spike-schema.ts";

type Outcome = "PASS" | "FAIL" | "INFO";
const results: { name: string; outcome: Outcome; detail: string }[] = [];
function report(name: string, outcome: Outcome, detail: string): void {
  results.push({ name, outcome, detail });
  console.log(`[${outcome}] ${name}: ${detail}`);
}
async function check(name: string, fn: () => Promise<[Outcome, string]>): Promise<void> {
  try {
    const [outcome, detail] = await fn();
    report(name, outcome, detail);
  } catch (e) {
    report(name, "FAIL", `threw: ${e instanceof Error ? e.message : String(e)}`);
  }
}
const withTimeout = <T>(p: Promise<T>, ms: number, label: string): Promise<T> =>
  Promise.race([
    p,
    new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`timeout after ${ms}ms: ${label}`)), ms)),
  ]);

const PORT = 54329;
const db = await PGlite.create({ extensions: { vector } });
await db.exec(SPIKE_SETUP_SQL);
await db.exec(`ALTER ROLE app_user LOGIN PASSWORD 'app_user'`);

const server = new PGLiteSocketServer({ db, host: "127.0.0.1", port: PORT, maxConnections: 20 });
await server.start();
console.log(`pglite-socket listening on ${server.getServerConn()}`);

const ownerUrl = `postgres://postgres:postgres@127.0.0.1:${PORT}/postgres`;
const appUrl = `postgres://app_user:app_user@127.0.0.1:${PORT}/postgres`;
const pool = new pg.Pool({ connectionString: ownerUrl, max: 8 });

await check("1. concurrent pooled connections", async () => {
  const clients = await withTimeout(
    Promise.all(Array.from({ length: 5 }, () => pool.connect())),
    10_000,
    "connect 5",
  );
  const pids = await Promise.all(
    clients.map(async (c) => (await c.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0]?.pid),
  );
  for (const c of clients) c.release();
  return [
    "PASS",
    `5 clients connected and held simultaneously; backend pids = ${JSON.stringify(pids)} (one shared PGlite session)`,
  ];
});

await check("2. login as app_user", async () => {
  const c = new pg.Client({ connectionString: appUrl });
  await withTimeout(c.connect(), 5000, "connect app_user");
  const r = await c.query<{ cu: string; su: string; n: number }>(
    "select current_user as cu, session_user as su, (select count(*)::int from notes) as n",
  );
  await c.end();
  const row = r.rows[0];
  const ok = row?.cu === "app_user";
  // Expected on pglite-socket: the startup-message user is ignored (one shared superuser session).
  // Not a blocker: withTenant always does `SET LOCAL ROLE app_user` (see checks 3, 5, 7).
  return [
    "INFO",
    `connected with user=app_user -> current_user=${row?.cu}, session_user=${row?.su}, visible notes without tenant=${row?.n}` +
      (ok
        ? ""
        : " -> startup user is IGNORED; every connection is the superuser postgres (RLS bypassed unless SET LOCAL ROLE)"),
  ];
});

await check("3. transaction pinning across connections", async () => {
  const a = await pool.connect();
  const b = await pool.connect();
  try {
    await a.query("begin");
    await a.query("set local role app_user");
    let bDone = false;
    const bQuery = b.query<{ cu: string }>("select current_user as cu").then((r) => {
      bDone = true;
      return r.rows[0]?.cu;
    });
    await new Promise((r) => setTimeout(r, 300));
    const blockedWhileOpen = !bDone;
    const aUser = (await a.query<{ cu: string }>("select current_user as cu")).rows[0]?.cu;
    await a.query("commit");
    const bUser = await withTimeout(bQuery, 5000, "b after commit");
    const ok = blockedWhileOpen && aUser === "app_user" && bUser === "postgres";
    return [
      ok ? "PASS" : "FAIL",
      `B blocked while A in tx=${blockedWhileOpen}; A current_user=${aUser}; B current_user after A commit=${bUser}`,
    ];
  } finally {
    a.release();
    b.release();
  }
});

await check("4. concurrent parameterized queries (extended protocol)", async () => {
  const N = 300;
  const got = await withTimeout(
    Promise.all(
      Array.from({ length: N }, (_, i) =>
        pool.query<{ v: number; t: string }>("select $1::int as v, $2::text as t", [i, `s${i}`]),
      ),
    ),
    30_000,
    "param queries",
  );
  const wrong = got.filter((r, i) => r.rows[0]?.v !== i || r.rows[0]?.t !== `s${i}`).length;
  return [wrong === 0 ? "PASS" : "FAIL", `${N} concurrent queries over pool(max 8): ${wrong} wrong results`];
});

await check("5. concurrent tenant transactions (SET LOCAL ROLE + set_config local)", async () => {
  const N = 60;
  const runs = await withTimeout(
    Promise.all(
      Array.from({ length: N }, async (_, i) => {
        const tenant = i % 2 === 0 ? "u1" : "u2";
        const c = await pool.connect();
        try {
          await c.query("begin");
          await c.query("set local role app_user");
          await c.query("select set_config('app.current_user_id', $1, true)", [tenant]);
          await new Promise((r) => setTimeout(r, Math.random() * 5));
          const r = await c.query<{ cu: string; owners: string[] }>(
            "select current_user as cu, coalesce(array_agg(distinct user_id), '{}') as owners from notes",
          );
          await c.query("commit");
          const row = r.rows[0];
          return row?.cu === "app_user" && row.owners.length === 1 && row.owners[0] === tenant;
        } catch (e) {
          await c.query("rollback").catch(() => undefined);
          throw e;
        } finally {
          c.release();
        }
      }),
    ),
    60_000,
    "tenant txs",
  );
  const bad = runs.filter((ok) => !ok).length;
  return [
    bad === 0 ? "PASS" : "FAIL",
    `${N} interleaved tenant transactions on 8 pooled conns: ${bad} saw wrong role/tenant`,
  ];
});

await check("6. session-level state leaks across connections", async () => {
  const a = await pool.connect();
  const b = await pool.connect();
  try {
    await a.query("set role app_user");
    await a.query("select set_config('app.current_user_id', 'u1', false)");
    const r = await b.query<{ cu: string; t: string }>(
      "select current_user as cu, current_setting('app.current_user_id', true) as t",
    );
    await a.query("reset role");
    await a.query("reset app.current_user_id");
    const leaked = r.rows[0]?.cu === "app_user" || r.rows[0]?.t === "u1";
    return [
      "INFO",
      `after A ran session-level SET ROLE/set_config, B sees current_user=${r.rows[0]?.cu}, tenant=${r.rows[0]?.t} -> ${
        leaked
          ? "LEAKS (single shared session): only transaction-scoped SET LOCAL / set_config(...,true) are safe"
          : "isolated"
      }`,
    ];
  } finally {
    a.release();
    b.release();
  }
});

await check("7. drizzle-orm/node-postgres transaction over socket", async () => {
  const d = drizzle({ client: pool });
  const out = await d.transaction(async (tx) => {
    await tx.execute(sql`set local role app_user`);
    await tx.execute(sql`select set_config('app.current_user_id', ${"u2"}, true)`);
    const r = await tx.execute<{ cu: string; n: number }>(
      sql`select current_user as cu, (select count(*)::int from notes) as n`,
    );
    const v = await tx.execute<{ label: string }>(
      sql`select 'vec' as label, ('[1,0,0]'::vector <=> '[0,1,0]'::vector) as d`,
    );
    return { ...r.rows[0], vec: v.rows.length };
  });
  const ok = out.cu === "app_user" && out.n === 1 && out.vec === 1;
  return [ok ? "PASS" : "FAIL", JSON.stringify(out)];
});

await pool.end();
await server.stop();
await db.close();

console.log("\nSummary:");
for (const r of results) console.log(`  ${r.outcome.padEnd(4)} ${r.name}`);
process.exit(results.some((r) => r.outcome === "FAIL") ? 1 : 0);
