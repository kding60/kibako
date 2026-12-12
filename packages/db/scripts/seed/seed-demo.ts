/**
 * Seeds one demo account: a Better Auth user with an email/password login (inserted as the owner,
 * because app_user has no privileges on auth tables) and its data, written through the real domain
 * services on the app_user UnitOfWork, so RLS, the Validation Gate, revisions and the Pending Inbox
 * all behave exactly as in normal use.
 *
 * Idempotent: if the email already exists, nothing is written (status "exists").
 */
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  type Actor,
  type Clock,
  createPackRegistry,
  createServices,
  type HtmlMetaReader,
  type ImageProcessor,
  type JsonObject,
  type LinkFetcher,
  LinkPreviewService,
  MediaService,
  type MediaStore,
  type PackDefinition,
  type Result,
  type UnitOfWork,
} from "@core/domain";
import { hashPassword } from "better-auth/crypto";
import { sql } from "drizzle-orm";
import type { Db } from "../../src/client.ts";
import { demoSteps, SEED_REF_PREFIX, type SeedStep } from "./demo-data.ts";
import { SEED_PHOTO_DIR, SEED_PHOTO_PREFIX } from "./recipe-photos.ts";

export interface SeedDemoOptions {
  /** Owner connection (Better Auth tables). */
  ownerDb: Db;
  /** app_user UnitOfWork (tenant data, RLS). */
  uow: UnitOfWork;
  packs: readonly PackDefinition[];
  email: string;
  password: string;
  name?: string;
  appUrl: string;
  /** "Today" for the dataset; history is spread over the 3 weeks before it. Default: now. */
  now?: Date;
  steps?: readonly SeedStep[];
  /**
   * Where the demo photos are uploaded (spec 07 D8): the configured store (local in dev, R2 in
   * production) and the real image processor, so the demo goes through the dashboard's pipeline.
   */
  media: { store: MediaStore; processor: ImageProcessor };
  /**
   * Link previews (spec 08 §8): the bundled fixture pages and the real HTML reader. Never the
   * network. Omit to seed without previews.
   */
  linkPreviews?: { fetcher: LinkFetcher; reader: HtmlMetaReader };
}

export interface SeedDemoResult {
  status: "created" | "exists";
  userId: string;
  /** Active records (pending creates and archived records excluded). */
  records: number;
  pending: number;
}

const AGENT: Actor = { kind: "agent", detail: "Claude" };
const USER: Actor = { kind: "user", detail: "dashboard" };
const DAY_MS = 24 * 60 * 60 * 1000;
const BACKDATED_COLUMNS = [
  ["records", "created_at"],
  ["records", "updated_at"],
  ["record_revisions", "created_at"],
  ["pending_changes", "created_at"],
  ["pending_changes", "resolved_at"],
] as const;

export async function seedDemo(options: SeedDemoOptions): Promise<SeedDemoResult> {
  const { ownerDb, email } = options;
  const steps = options.steps ?? demoSteps;
  const existing = rowsOf<{ id: string }>(
    await ownerDb.execute(sql`select id from "user" where lower(email) = lower(${email})`),
  );
  if (existing[0]) return { status: "exists", userId: existing[0].id, records: 0, pending: 0 };

  const today = options.now ?? new Date();
  const maxDay = Math.max(0, ...steps.map((s) => s.daysLater));
  const start = new Date(today.getTime() - (maxDay + 1) * DAY_MS);
  let current = start;
  const clock: Clock = { now: () => new Date(current.getTime()) };

  const userId = randomUUID();
  const passwordHash = await hashPassword(options.password);
  await ownerDb.transaction(async (tx) => {
    await tx.execute(sql`
      insert into "user" (id, name, email, email_verified, created_at, updated_at)
      values (${userId}, ${options.name ?? "Demo User"}, ${email}, true, ${start}, ${start})`);
    // Better Auth's email/password login: provider "credential", account id = user id.
    await tx.execute(sql`
      insert into "account" (id, account_id, provider_id, user_id, password, created_at, updated_at)
      values (${randomUUID()}, ${userId}, 'credential', ${userId}, ${passwordHash}, ${start}, ${start})`);
  });

  // Timestamps are assigned by the database (it is the audit trail's clock), so each step's new
  // rows are moved back to the step's simulated time afterwards. Rows already moved are weeks in
  // the past, so "at or after the start of this run" picks out exactly the rows the step wrote.
  const [{ since } = { since: new Date() }] = rowsOf<{ since: Date }>(
    await ownerDb.execute(sql`select now() - interval '1 minute' as since`),
  );
  const backdate = (at: Date) =>
    ownerDb.transaction(async (tx) => {
      for (const [table, column] of BACKDATED_COLUMNS) {
        await tx.execute(
          sql`update ${sql.identifier(table)} set ${sql.identifier(column)} = ${at}
              where user_id = ${userId} and ${sql.identifier(column)} >= ${since}`,
        );
      }
    });

  const services = createServices({
    uow: options.uow,
    packs: createPackRegistry([...options.packs]),
    clock,
    ids: { uuid: () => randomUUID() },
    appUrl: options.appUrl,
  });

  const media = new MediaService({
    uow: options.uow,
    packs: createPackRegistry([...options.packs]),
    clock,
    ids: { uuid: () => randomUUID() },
    store: options.media.store,
    processor: options.media.processor,
    records: services.records,
  });
  /** Uploads a placeholder photo (`seed-photo:<file>`) and stores its `/media/<id>` instead. */
  const withUploadedPhotos = async (data: JsonObject, where: string): Promise<JsonObject> => {
    const raw = data.photo;
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return data;
    const photo = raw as JsonObject;
    if (typeof photo.src !== "string" || !photo.src.startsWith(SEED_PHOTO_PREFIX)) return data;
    const file = photo.src.slice(SEED_PHOTO_PREFIX.length);
    if (!/^[a-z0-9-]+\.jpg$/.test(file)) throw new Error(`${where}: bad seed photo name ${file}`);
    const bytes = new Uint8Array(await readFile(join(SEED_PHOTO_DIR, file)));
    const uploaded = await media.upload(userId, bytes);
    if (!uploaded.ok)
      throw new Error(`${where}: upload of ${file} failed: ${JSON.stringify(uploaded.error)}`);
    return { ...data, photo: { ...photo, src: uploaded.value.src } };
  };

  const ids = new Map<string, string>();
  const pendingIds = new Map<string, string>();
  const idOf = (key: string): string => {
    const id = ids.get(key);
    if (!id) throw new Error(`seed: step refers to "${key}" before it was created`);
    return id;
  };

  /** Swaps `seedRef(key)` placeholders in `related` for the ids of records seeded earlier. */
  const withSeedRefs = (data: JsonObject): JsonObject => {
    const related = data.related;
    if (!Array.isArray(related)) return data;
    return {
      ...data,
      related: related.map((link: JsonObject) =>
        typeof link.record_id === "string" && link.record_id.startsWith(SEED_REF_PREFIX)
          ? { ...link, record_id: idOf(link.record_id.slice(SEED_REF_PREFIX.length)) }
          : link,
      ),
    };
  };

  for (const [index, step] of steps.entries()) {
    // Spread the day's writes over working hours so ordering is stable and timestamps look real.
    current = new Date(start.getTime() + step.daysLater * DAY_MS + (9 * 60 + index * 7) * 60 * 1000);
    const actor = step.kind !== "approve" && step.who === "agent" ? AGENT : USER;
    const where = `seed step ${index + 1} (${step.kind} ${step.key})`;
    if (step.kind === "create") {
      const res = unwrap(
        await services.records.upsert(userId, actor, {
          packType: step.pack,
          data: withSeedRefs(await withUploadedPhotos(structuredClone(step.data), where)),
          ...(step.mode ? { mode: step.mode } : {}),
        }),
        where,
      );
      ids.set(step.key, res.recordId);
      if (res.pendingChangeId) pendingIds.set(step.key, res.pendingChangeId);
    } else if (step.kind === "approve") {
      const pendingId = pendingIds.get(step.key);
      if (!pendingId) throw new Error(`${where}: nothing pending for "${step.key}"`);
      unwrap(await services.pending.approve(userId, USER, pendingId), where);
      pendingIds.delete(step.key);
    } else if (step.kind === "update") {
      const res = unwrap(
        await services.records.upsert(userId, actor, {
          packType: await packOf(services, userId, idOf(step.key), where),
          id: idOf(step.key),
          data: withSeedRefs(await withUploadedPhotos(structuredClone(step.data), where)),
        }),
        where,
      );
      if (res.pendingChangeId) pendingIds.set(step.key, res.pendingChangeId);
    } else {
      unwrap(await services.records.archive(userId, actor, idOf(step.key)), where);
    }
    await backdate(current);
  }

  // Link previews (spec 08 §8): the same post-save sync the app runs, fed by the fixture pages.
  if (options.linkPreviews) {
    const previews = new LinkPreviewService({
      uow: options.uow,
      packs: createPackRegistry([...options.packs]),
      clock,
      fetcher: options.linkPreviews.fetcher,
      reader: options.linkPreviews.reader,
      media,
    });
    for (const [key, id] of ids) {
      const outcome = await previews.syncAfterWrite(userId, id);
      if (outcome.kind === "fetched" && outcome.status !== "ready") {
        throw new Error(`seed: link preview for "${key}" failed (${outcome.failure ?? "unknown"})`);
      }
    }
  }

  const counts = unwrap(await services.records.countsByPack(userId), "count records");
  const pending = unwrap(await services.pending.countPending(userId), "count pending");
  return {
    status: "created",
    userId,
    records: Object.values(counts).reduce((a, b) => a + b, 0),
    pending,
  };
}

async function packOf(
  services: ReturnType<typeof createServices>,
  userId: string,
  id: string,
  where: string,
): Promise<string> {
  return unwrap(await services.records.get(userId, id), where).packType;
}

function unwrap<T>(result: Result<T>, where: string): T {
  if (!result.ok) throw new Error(`${where} failed: ${JSON.stringify(result.error)}`);
  return result.value;
}

function rowsOf<T>(result: unknown): T[] {
  if (typeof result === "object" && result !== null && "rows" in result && Array.isArray(result.rows)) {
    return result.rows as T[];
  }
  throw new TypeError("seed: result has no rows array");
}
