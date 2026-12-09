/**
 * `pnpm db:dev` — local Postgres without Docker (spec 02 §5, ADR-2).
 *
 * Runs PGlite (+ pgvector) persisted under <repo>/.data/pglite and exposes it over the Postgres
 * wire protocol on 127.0.0.1:5433 via @electric-sql/pglite-socket.
 *
 * IMPORTANT (M0 spike, see packages/db/spike/socket-check.ts):
 *  - All socket connections share ONE PGlite session, always the superuser `postgres`; the
 *    login user in DATABASE_URL is ignored. RLS is therefore only enforced because withTenant
 *    runs `SET LOCAL ROLE app_user` in every tenant transaction.
 *  - Transactions are pinned to their connection (other connections wait), so transaction-scoped
 *    state (SET LOCAL, set_config(..., true)) is safe. Session-level SET / set_config(..., false)
 *    leaks to every other connection — never use them.
 */
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { MIGRATIONS_FOLDER, runMigrations } from "../src/migrate.ts";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../..");
const dataDir = resolve(process.env.PGLITE_DATA_DIR ?? resolve(repoRoot, ".data/pglite"));
const host = process.env.DB_DEV_HOST ?? "127.0.0.1";
const port = Number(process.env.DB_DEV_PORT ?? 5433);

mkdirSync(dataDir, { recursive: true });
const pglite = await PGlite.create({ dataDir, extensions: { vector } });

await pglite.exec(`
  CREATE EXTENSION IF NOT EXISTS vector;
  DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
      CREATE ROLE app_user NOSUPERUSER NOBYPASSRLS;
    END IF;
  END $$;
  ALTER ROLE app_user LOGIN PASSWORD 'app_user'; -- dev only
`);

// Same migrator as `pnpm db:migrate` / the test harness (runs as the PGlite owner `postgres`).
await runMigrations({ pglite });
console.log(`[db:dev] migrations applied from ${MIGRATIONS_FOLDER}`);

const server = new PGLiteSocketServer({ db: pglite, host, port, maxConnections: 32 });
pinExtendedProtocolBatches(server);
await server.start();
console.log(`[db:dev] PGlite (${dataDir}) listening on ${server.getServerConn()}`);
console.log(`[db:dev] DATABASE_URL=postgres://app_user:app_user@${host}:${port}/postgres`);
console.log(`[db:dev] DATABASE_URL_MIGRATIONS=postgres://postgres@${host}:${port}/postgres`);

/**
 * M5 fix (found by the Playwright smoke run): pglite-socket 0.3.1 queues every protocol MESSAGE
 * separately and only keeps one connection's messages together while PGlite is inside a
 * transaction. Outside a transaction an extended-protocol query (Parse, Bind, Describe, Execute,
 * Sync — what node-postgres sends for every parameterized query) can interleave with another
 * connection's, which replaces the shared session's unnamed prepared statement: "unnamed prepared
 * statement does not exist" (SQLSTATE 26000) under concurrent page renders. This replaces the
 * queue's scheduler with the same algorithm plus one rule: after a non-terminal extended-protocol
 * message, keep serving the same connection until its Sync ('S') / simple Query ('Q') / Terminate
 * ('X'). It also clears the pin when that connection goes away and keeps the queue alive after a
 * failed message (the original returns with `processing` stuck at true).
 */
function pinExtendedProtocolBatches(socketServer: PGLiteSocketServer): void {
  interface Item {
    handlerId: number;
    message: Uint8Array;
    resolve: (bytes: number) => void;
    reject: (error: unknown) => void;
    onData: (data: Uint8Array) => void;
  }
  interface Queue {
    queue: Item[];
    processing: boolean;
    lastHandlerId: number | null;
    db: PGlite;
    processQueue: () => Promise<void>;
    clearQueueForHandler: (handlerId: number) => void;
  }
  const q = (socketServer as unknown as { queryQueue?: Queue }).queryQueue;
  if (!q || typeof q.processQueue !== "function") throw new Error("pglite-socket internals changed");
  const BATCH_END = new Set([0x53 /* S */, 0x51 /* Q */, 0x58 /* X */]);
  const BATCH_PART = new Set([
    0x50 /* P */, 0x42 /* B */, 0x44 /* D */, 0x45 /* E */, 0x43 /* C */, 0x48 /* H */,
  ]);
  let openBatch = false;
  const clear = q.clearQueueForHandler.bind(q);
  q.clearQueueForHandler = (handlerId) => {
    if (q.lastHandlerId === handlerId) openBatch = false;
    clear(handlerId);
  };
  q.processQueue = async () => {
    if (q.processing || q.queue.length === 0) return;
    q.processing = true;
    try {
      while (q.queue.length > 0) {
        let item: Item | undefined;
        if (q.lastHandlerId !== null && (openBatch || q.db.isInTransaction())) {
          const i = q.queue.findIndex((r) => r.handlerId === q.lastHandlerId);
          item = i === -1 ? undefined : q.queue.splice(i, 1)[0];
        } else {
          item = q.queue.shift();
        }
        if (!item) break; // wait for the pinned connection's next message
        const current = item;
        let bytes = 0;
        try {
          await q.db.runExclusive(() =>
            q.db.execProtocolRawStream(current.message, {
              onRawData: (data: Uint8Array) => {
                bytes += data.length;
                current.onData(data);
              },
            }),
          );
        } catch (error) {
          q.lastHandlerId = current.handlerId;
          openBatch = false;
          current.reject(error);
          continue;
        }
        const type = current.message[0] ?? 0;
        if (BATCH_END.has(type)) openBatch = false;
        else if (BATCH_PART.has(type)) openBatch = true;
        q.lastHandlerId = current.handlerId;
        current.resolve(bytes);
      }
    } finally {
      q.processing = false;
    }
  };
}

let stopping = false;
async function shutdown(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  console.log(`[db:dev] ${signal}: stopping`);
  await server.stop();
  await pglite.close();
  process.exit(0);
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
