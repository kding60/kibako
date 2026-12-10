import type { DemoEntryStats } from "@core/domain";
import { and, count, eq, gt, lte, min, or, sql } from "drizzle-orm";
import type { Db } from "./client.ts";
import { session, user } from "./schema/auth.ts";

// The public demo's queries over Better Auth's tables (spec 09 D8, D9). OWNER connection only:
// app_user has no privileges on auth tables (spec 02 C4). Sessions themselves are created by Better
// Auth (apps/web demo plugin); these only find, count and delete.

/** The user id for an email (case-insensitive), or null. */
export async function findUserIdByEmail(ownerDb: Db, email: string): Promise<string | null> {
  const rows = await ownerDb
    .select({ id: user.id })
    .from(user)
    .where(eq(sql`lower(${user.email})`, email.trim().toLowerCase()))
    .limit(1);
  return rows[0]?.id ?? null;
}

/** The email of a user id, or null. */
export async function findUserEmail(ownerDb: Db, userId: string): Promise<string | null> {
  const rows = await ownerDb.select({ email: user.email }).from(user).where(eq(user.id, userId)).limit(1);
  return rows[0]?.email ?? null;
}

/** Read-only sessions started from `ip` strictly after `since`, and the oldest of them. */
export async function demoSessionEntriesSince(ownerDb: Db, ip: string, since: Date): Promise<DemoEntryStats> {
  const rows = await ownerDb
    .select({ n: count(), oldest: min(session.createdAt) })
    .from(session)
    .where(and(eq(session.readOnly, true), eq(session.ipAddress, ip), gt(session.createdAt, since)));
  const row = rows[0];
  return { count: Number(row?.n ?? 0), oldest: row?.oldest ? new Date(row.oldest) : null };
}

/** Deletes read-only sessions expired by `now` or created at or before `createdBefore`. */
export async function deleteExpiredDemoSessions(
  ownerDb: Db,
  now: Date,
  createdBefore: Date,
): Promise<number> {
  const deleted = await ownerDb
    .delete(session)
    .where(
      and(eq(session.readOnly, true), or(lte(session.expiresAt, now), lte(session.createdAt, createdBefore))),
    )
    .returning({ id: session.id });
  return deleted.length;
}
