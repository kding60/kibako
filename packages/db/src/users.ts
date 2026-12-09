import { asc } from "drizzle-orm";
import type { Db } from "./client.ts";
import { user } from "./schema/auth.ts";

/**
 * Every user id, oldest first. For cross-tenant maintenance jobs (`pnpm media:gc`, spec 07 §4.6),
 * which then work on each tenant through `UnitOfWork.forTenant`. Needs the OWNER connection: the
 * app_user role has no privileges on Better Auth tables (spec 02 C4).
 */
export async function listUserIds(ownerDb: Db): Promise<string[]> {
  const rows = await ownerDb.select({ id: user.id }).from(user).orderBy(asc(user.createdAt), asc(user.id));
  return rows.map((r) => r.id);
}
