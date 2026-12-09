// Service test harness: InMemoryUnitOfWork + local test packs.
// Deliberately NOT @core/packs: domain must stay free of a (dev) dependency on a package that
// depends on it (cyclic workspace graph); the real packs are exercised by the PGlite integration
// suite in @core/db (packages/db/test/services).
import type { PackDefinition, TenantRepos, UnitOfWork } from "../../src/index.ts";
import { type Actor, createPackRegistry, createServices, type Result } from "../../src/index.ts";
import { fixedClock, InMemoryUnitOfWork, sequentialIds } from "../../src/testing/index.ts";
import { samplePack } from "../fixtures/sample-pack.ts";

/** auto pack, identity ["title"]. */
export const notesPack = samplePack({ type: "notes", displayName: "Notes", captureMode: "auto" });
/** suggest pack. */
export const draftsPack = samplePack({ type: "drafts", displayName: "Drafts", captureMode: "suggest" });
/** explicit pack. */
export const memosPack = samplePack({ type: "memos", displayName: "Memos", captureMode: "explicit" });
/** v2 pack: v1 stored the title under `name`. */
export const legacyPack: PackDefinition = samplePack({
  type: "legacy",
  displayName: "Legacy",
  version: 2,
  migrations: {
    1: (data) => {
      const { name, ...rest } = data as Record<string, unknown>;
      return { ...rest, title: name };
    },
  },
});

export const testPacks = [notesPack, draftsPack, memosPack, legacyPack];

export const APP_URL = "https://app.test/";
export const agent: Actor = { kind: "agent", detail: "claude-code" };
export const user: Actor = { kind: "user", detail: "dashboard" };

export const ALICE = "user-alice";
export const BOB = "user-bob";

export type RecordCalls = { method: string; id: unknown }[];

/** Wraps a UnitOfWork and logs every RecordRepo call (to assert lockById usage). */
export function spyUow(inner: UnitOfWork): UnitOfWork & { calls: RecordCalls } {
  const calls: RecordCalls = [];
  return {
    calls,
    forTenant<T>(userId: string, fn: (repos: TenantRepos) => Promise<T>): Promise<T> {
      return inner.forTenant(userId, (repos) => {
        const records = new Proxy(repos.records, {
          get(target, prop, receiver) {
            const value: unknown = Reflect.get(target, prop, receiver);
            if (typeof value !== "function") return value;
            return (...args: unknown[]) => {
              calls.push({ method: String(prop), id: args[0] });
              return (value as (...a: unknown[]) => unknown).apply(target, args);
            };
          },
        });
        return fn({ ...repos, records });
      });
    },
  };
}

export function setup() {
  const clock = fixedClock("2026-03-01T10:00:00.000Z");
  const store = new InMemoryUnitOfWork({ clock, ids: sequentialIds("aa") });
  const uow = spyUow(store);
  const ids = sequentialIds("bb");
  const packs = createPackRegistry(testPacks);
  const services = createServices({ uow, packs, clock, ids, appUrl: APP_URL });
  /** Direct repo access (bypasses services) for arrangement and assertions. */
  const as = <T>(userId: string, fn: (repos: TenantRepos) => Promise<T>) => store.forTenant(userId, fn);
  return { clock, store, uow, ids, packs, services, as, ...services };
}

/** Unwrap an ok Result or fail the test with the error. */
export function value<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`expected ok, got ${JSON.stringify(result.error)}`);
  return result.value;
}

/** The error of a failed Result (fails the test on ok). */
export function error<T>(result: Result<T>) {
  if (result.ok) throw new Error(`expected an error, got ${JSON.stringify(result.value)}`);
  return result.error;
}

/** Everything a tenant has: to assert "nothing was written". */
export async function snapshot(as: ReturnType<typeof setup>["as"], userId: string) {
  return as(userId, async (r) => ({
    records: await Promise.all(
      ["notes", "drafts", "memos", "legacy"].map((p) => r.records.list({ packType: p }).then((x) => x.items)),
    ).then((x) => x.flat()),
    revisions: await r.revisions.listRecent(200),
    pending: await r.pending.list({ limit: 200 }),
  }));
}
