import { sql } from "drizzle-orm";
import type { Db } from "./client.ts";
import { UnsafeRuntimeRoleError } from "./errors.ts";

/** Predefined / platform roles whose members bypass table privileges or RLS. */
const DANGEROUS_ROLES = ["pg_read_all_data", "pg_write_all_data", "neon_superuser"];

interface RoleRow {
  who: string;
  rolname: string;
  rolsuper: boolean;
  rolbypassrls: boolean;
  dangerous: string[] | null;
}

/**
 * Startup guard for the RUNTIME connection (`DATABASE_URL`, meant to be app_user): throws
 * `UnsafeRuntimeRoleError` if the session user or current user is a superuser, has BYPASSRLS, or is
 * a member (direct or indirect, with or without INHERIT) of pg_read_all_data / pg_write_all_data /
 * neon_superuser (those that exist). RLS isolation (ADR-3) is meaningless for such a role.
 *
 * Call it once at startup in production (M4a). It checks the *login* role, so it fails against
 * `pnpm db:dev` (pglite-socket always runs as the superuser `postgres`; there `withTenant`'s
 * `SET LOCAL ROLE app_user` is what enforces RLS) and against an owner connection.
 */
export async function assertRuntimeRoleSafe(db: Pick<Db, "execute">): Promise<void> {
  const result = await db.execute(sql`
    select who, r.rolname::text as rolname, r.rolsuper, r.rolbypassrls,
           (select array_agg(g.rolname::text order by g.rolname)
              from pg_roles g
             where g.rolname in (${sql.join(
               DANGEROUS_ROLES.map((r) => sql`${r}`),
               sql`, `,
             )})
               and pg_has_role(r.oid, g.oid, 'MEMBER')) as dangerous
      from (values ('session_user', session_user::text), ('current_user', current_user::text)) as u(who, name)
      join pg_roles r on r.rolname = u.name`);
  const rows = (result as unknown as { rows: RoleRow[] }).rows;
  const problems: string[] = [];
  for (const row of rows) {
    const label = `${row.who} "${row.rolname}"`;
    if (row.rolsuper) problems.push(`${label} is a superuser`);
    if (row.rolbypassrls) problems.push(`${label} has BYPASSRLS`);
    for (const role of row.dangerous ?? []) problems.push(`${label} is a member of ${role}`);
  }
  if (rows.length === 0) problems.push("could not read the connection's roles from pg_roles");
  if (problems.length > 0) throw new UnsafeRuntimeRoleError([...new Set(problems)]);
}
