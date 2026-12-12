/**
 * App tables (spec 02 §1). Every table is tenant-scoped by `user_id` and protected by RLS
 * (ENABLE + FORCE, policy `tenant_isolation`) in the hand-written migration `0001_rls.sql`;
 * app_user's grants are explicit per table in `0003_privileges.sql`.
 * Embeddings are deferred (ADR-12): no vector column, no vector extension.
 *
 * Cross-table references inside a tenant are COMPOSITE foreign keys that include `user_id`
 * (backed by UNIQUE (id, user_id)): FK checks run as the table owner and bypass RLS, so a plain
 * `record_id → records(id)` FK would accept (and thereby confirm the existence of) another
 * tenant's record id. With `(record_id, user_id)` such an insert fails exactly like a random id.
 */
import type { JsonObject } from "@core/domain";
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { user } from "./auth.ts";

const userId = () =>
  text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" });
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

export const records = pgTable(
  "records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: userId(),
    packType: varchar("pack_type", { length: 64 }).notNull(),
    schemaVersion: integer("schema_version").notNull().default(1),
    status: varchar("status", { length: 16 }).notNull().default("active"),
    data: jsonb("data").$type<JsonObject>().notNull(),
    /** Flattened string leaves, maintained by the app on every write. */
    searchText: text("search_text").notNull().default(""),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("records_status_check", sql`${t.status} in ('active', 'archived')`),
    /** Target of the composite (record_id, user_id) FK from record_revisions. */
    unique("records_id_user_id_unique").on(t.id, t.userId),
    index("records_user_pack_status_idx").on(t.userId, t.packType, t.status, t.updatedAt.desc()),
    index("records_data_gin").using("gin", t.data.op("jsonb_path_ops")),
    // No GIN FTS index: search's `fts OR ilike` predicate cannot use it, and per-user corpora are
    // small (records_user_pack_status_idx narrows to the tenant). Re-add together with a query that
    // can use it if corpora grow.
  ],
);

export const recordRevisions = pgTable(
  "record_revisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Monotonic ordering key; created_at ties within one transaction. */
    seq: bigint("seq", { mode: "number" }).notNull().generatedAlwaysAsIdentity(),
    /** FK (record_id, user_id) → records(id, user_id), ON DELETE NO ACTION: see table config. */
    recordId: uuid("record_id").notNull(),
    userId: userId(),
    packType: varchar("pack_type", { length: 64 }).notNull(),
    operation: varchar("operation", { length: 16 }).notNull(),
    schemaVersion: integer("schema_version").notNull(),
    previousData: jsonb("previous_data").$type<JsonObject>(),
    newData: jsonb("new_data").$type<JsonObject>(),
    previousStatus: varchar("previous_status", { length: 16 }),
    newStatus: varchar("new_status", { length: 16 }).notNull(),
    actor: varchar("actor", { length: 16 }).notNull(),
    actorDetail: varchar("actor_detail", { length: 128 }),
    /** FK (reverts_revision_id, user_id) → record_revisions(id, user_id). */
    revertsRevisionId: uuid("reverts_revision_id"),
    /** How an approval revision was approved ('dashboard' | 'chat'); null = direct write (0004). */
    approvedVia: varchar("approved_via", { length: 16 }),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      "record_revisions_operation_check",
      sql`${t.operation} in ('create', 'update', 'archive', 'restore', 'revert')`,
    ),
    // 'system' (0006, spec 08): the server's own change, today only the photo taken from a source link.
    check("record_revisions_actor_check", sql`${t.actor} in ('agent', 'user', 'system')`),
    check("record_revisions_approved_via_check", sql`${t.approvedVia} in ('dashboard', 'chat')`),
    unique("record_revisions_id_user_id_unique").on(t.id, t.userId),
    // NO ACTION (checked at end of statement), not RESTRICT (checked immediately) and not CASCADE:
    // a record can never be deleted out from under its audit trail, but deleting the *user*
    // cascades records and revisions in the same statement and passes the end-of-statement check.
    foreignKey({
      name: "record_revisions_record_fk",
      columns: [t.recordId, t.userId],
      foreignColumns: [records.id, records.userId],
    }),
    foreignKey({
      name: "record_revisions_reverts_fk",
      columns: [t.revertsRevisionId, t.userId],
      foreignColumns: [t.id, t.userId],
    }),
    index("record_revisions_record_idx").on(t.recordId, t.seq.desc()),
    index("record_revisions_user_idx").on(t.userId, t.seq.desc()),
  ],
);

export const pendingChanges = pgTable(
  "pending_changes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /**
     * Monotonic insertion order. created_at ties (same transaction; PGlite's clock has millisecond
     * resolution) would otherwise make list / listPendingForRecord order — and therefore the
     * re-merge order of pending updates — nondeterministic.
     */
    seq: bigint("seq", { mode: "number" }).notNull().generatedAlwaysAsIdentity(),
    userId: userId(),
    packType: varchar("pack_type", { length: 64 }).notNull(),
    /** Target record; pre-allocated for create (no FK: the row may not exist yet). */
    recordId: uuid("record_id").notNull(),
    operation: varchar("operation", { length: 16 }).notNull(),
    payload: jsonb("payload").$type<JsonObject>(),
    schemaVersion: integer("schema_version").notNull(),
    reason: varchar("reason", { length: 32 }).notNull(),
    actorDetail: varchar("actor_detail", { length: 128 }),
    status: varchar("status", { length: 16 }).notNull().default("pending"),
    failure: jsonb("failure").$type<unknown>(),
    createdAt: createdAt(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => [
    check("pending_changes_operation_check", sql`${t.operation} in ('create', 'update', 'archive')`),
    check(
      "pending_changes_status_check",
      sql`${t.status} in ('pending', 'approved', 'rejected', 'superseded', 'failed')`,
    ),
    index("pending_changes_user_status_idx").on(t.userId, t.status, t.seq.desc()),
    index("pending_changes_record_idx").on(t.recordId),
  ],
);

export const userViewConfigs = pgTable(
  "user_view_configs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: userId(),
    packType: varchar("pack_type", { length: 64 }).notNull(),
    viewOverride: jsonb("view_override").$type<unknown>().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique("user_view_configs_user_pack_unique").on(t.userId, t.packType)],
);

export const userPackSettings = pgTable(
  "user_pack_settings",
  {
    userId: userId(),
    packType: varchar("pack_type", { length: 64 }).notNull(),
    enabled: boolean("enabled").notNull().default(true),
    /** null = pack default. */
    captureMode: varchar("capture_mode", { length: 16 }),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.packType] }),
    check("user_pack_settings_capture_mode_check", sql`${t.captureMode} in ('auto', 'suggest', 'explicit')`),
  ],
);

/**
 * Per-user, pack-independent settings (E2E review, migration 0004). One row per user, created on
 * first save; no row = defaults. `allow_chat_approvals`: opt-in for approving pending changes from
 * an MCP Apps chat card (resolve_pending), default false.
 */
export const userSettings = pgTable("user_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  allowChatApprovals: boolean("allow_chat_approvals").notNull().default(false),
  updatedAt: updatedAt(),
});

/**
 * Uploaded photos (spec 07 §3, migration 0005). One row per upload; the objects (three WebP sizes)
 * live in the media store under random keys. `record_id` is set on first attach (composite FK, like
 * every in-tenant reference); `detached_at` marks a photo held only for undo. Timestamps come from
 * the domain clock (GC and the upload rate window are deterministic in tests).
 */
export const media = pgTable(
  "media",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: userId(),
    recordId: uuid("record_id"),
    status: varchar("status", { length: 16 }).notNull().default("uploading"),
    keySmall: text("key_small").notNull(),
    keyMedium: text("key_medium").notNull(),
    keyLarge: text("key_large").notNull(),
    contentType: varchar("content_type", { length: 64 }).notNull(),
    bytes: bigint("bytes", { mode: "number" }).notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    attachedAt: timestamp("attached_at", { withTimezone: true }),
    detachedAt: timestamp("detached_at", { withTimezone: true }),
  },
  (t) => [
    check("media_status_check", sql`${t.status} in ('uploading', 'ready', 'deleting')`),
    check("media_bytes_check", sql`${t.bytes} >= 0`),
    unique("media_id_user_id_unique").on(t.id, t.userId),
    // NO ACTION like record_revisions: records are never deleted except by deleting the user, which
    // cascades both in one statement.
    foreignKey({
      name: "media_record_fk",
      columns: [t.recordId, t.userId],
      foreignColumns: [records.id, records.userId],
    }),
    index("media_user_status_idx").on(t.userId, t.status, t.createdAt),
    index("media_record_idx").on(t.recordId),
  ],
);

/**
 * Link previews (spec 08 §2): one row per user, record and URL. Preview text is cleaned plain text
 * (domain `cleanPreviewText`). `image_media_id` is the photo taken from the page, when it was stored;
 * its composite FK to media is `ON DELETE SET NULL (image_media_id)` and is hand-written in
 * 0006_link_previews.sql (drizzle-kit cannot express a column list).
 */
export const linkPreviews = pgTable(
  "link_previews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: userId(),
    recordId: uuid("record_id").notNull(),
    url: varchar("url", { length: 2048 }).notNull(),
    status: varchar("status", { length: 16 }).notNull(),
    failure: varchar("failure", { length: 32 }),
    title: varchar("title", { length: 300 }),
    siteName: varchar("site_name", { length: 100 }),
    description: varchar("description", { length: 500 }),
    finalUrl: varchar("final_url", { length: 2048 }),
    imageUrl: varchar("image_url", { length: 2048 }),
    photoState: varchar("photo_state", { length: 16 }).notNull().default("none"),
    imageMediaId: uuid("image_media_id"),
    attemptedAt: timestamp("attempted_at", { withTimezone: true }).notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    check("link_previews_status_check", sql`${t.status} in ('pending', 'ready', 'failed')`),
    check(
      "link_previews_photo_state_check",
      sql`${t.photoState} in ('none', 'applied', 'declined', 'had_photo', 'no_image', 'quota_full', 'failed')`,
    ),
    unique("link_previews_id_user_id_unique").on(t.id, t.userId),
    unique("link_previews_user_record_url_unique").on(t.userId, t.recordId, t.url),
    foreignKey({
      name: "link_previews_record_fk",
      columns: [t.recordId, t.userId],
      foreignColumns: [records.id, records.userId],
    }),
    index("link_previews_user_attempted_idx").on(t.userId, t.attemptedAt),
  ],
);

/**
 * One row per outbound page fetch a user's previews started (spec 08 §3.1 step 3): the per-user
 * limit counts these, refreshes included, so re-claiming one row or pruning old links never hides
 * a fetch. Rows older than an hour are deleted as new ones are written.
 */
export const linkFetchAttempts = pgTable(
  "link_fetch_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: userId(),
    attemptedAt: timestamp("attempted_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("link_fetch_attempts_user_attempted_idx").on(t.userId, t.attemptedAt)],
);

/**
 * A record's cover (2026-12-11): one row per record, a link to a public catalogue's image (Open
 * Library, TVmaze) and its page, never the image. `lookup_key` is what the last lookup was for, so a
 * new title looks again; `removed` means the person took the cover away.
 */
export const recordCovers = pgTable(
  "record_covers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: userId(),
    recordId: uuid("record_id").notNull(),
    lookupKey: varchar("lookup_key", { length: 600 }).notNull(),
    status: varchar("status", { length: 16 }).notNull(),
    provider: varchar("provider", { length: 32 }),
    imageUrl: varchar("image_url", { length: 2048 }),
    largeImageUrl: varchar("large_image_url", { length: 2048 }),
    sourceUrl: varchar("source_url", { length: 2048 }),
    attemptedAt: timestamp("attempted_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    check(
      "record_covers_status_check",
      sql`${t.status} in ('pending', 'found', 'none', 'failed', 'removed')`,
    ),
    unique("record_covers_user_record_unique").on(t.userId, t.recordId),
    foreignKey({
      name: "record_covers_record_fk",
      columns: [t.recordId, t.userId],
      foreignColumns: [records.id, records.userId],
    }),
  ],
);

/**
 * Links between records (2026-12-11): an index of the record references in record data (the
 * `related` field), maintained by the domain write path in the same transaction as the data, never
 * written on its own. `path` is the JSON Pointer of the field holding the reference ("/related"), so
 * typed reference fields can share the table. Both ends are composite FKs (NO ACTION, like
 * record_revisions): a link can only join two records of one tenant, and records are only deleted by
 * deleting the user, which cascades everything in one statement.
 */
export const recordLinks = pgTable(
  "record_links",
  {
    userId: userId(),
    fromRecordId: uuid("from_record_id").notNull(),
    toRecordId: uuid("to_record_id").notNull(),
    path: varchar("path", { length: 128 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    primaryKey({
      name: "record_links_pk",
      columns: [t.userId, t.fromRecordId, t.path, t.toRecordId],
    }),
    check("record_links_not_self", sql`${t.fromRecordId} <> ${t.toRecordId}`),
    foreignKey({
      name: "record_links_from_fk",
      columns: [t.fromRecordId, t.userId],
      foreignColumns: [records.id, records.userId],
    }),
    foreignKey({
      name: "record_links_to_fk",
      columns: [t.toRecordId, t.userId],
      foreignColumns: [records.id, records.userId],
    }),
    // "Linked from": the inbound lookup, newest first.
    index("record_links_inbound_idx").on(t.userId, t.toRecordId, t.createdAt.desc()),
  ],
);

/** The eleven RLS-protected app tables (order: safe for TRUNCATE ... CASCADE lists). */
export const APP_TABLE_NAMES = [
  "records",
  "record_revisions",
  "pending_changes",
  "user_view_configs",
  "user_pack_settings",
  "user_settings",
  "media",
  "link_previews",
  "link_fetch_attempts",
  "record_covers",
  "record_links",
] as const;
