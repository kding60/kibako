// @core/db — Drizzle schema, migrations, createDb, repositories (spec 02).
// Public surface is deliberately small: the UnitOfWork (the only way to reach tenant data), the
// client factory, the Better Auth tables, the runtime-role guard and errors. `withTenant` / `Tx` are
// internal (a raw transaction handle must never reach app code); tests get them from
// `@core/db/testing`. Drizzle row types never cross this boundary.
export { closeDb, createDb, type Db, type DbTarget } from "./client.ts";
export {
  deleteExpiredDemoSessions,
  demoSessionEntriesSince,
  findUserEmail,
  findUserIdByEmail,
} from "./demo-sessions.ts";
export {
  IdConflictError,
  InvalidCursorError,
  RecordNotFoundError,
  StaleStateError,
  UnsafeRuntimeRoleError,
} from "./errors.ts";
export { assertRuntimeRoleSafe } from "./runtime-role.ts";
/** Better Auth tables for `drizzleAdapter(authDb, { provider: "pg", schema: authSchema })`. App tables stay internal (repos only). */
export * as authSchema from "./schema/auth.ts";
export { DrizzleUnitOfWork } from "./unit-of-work.ts";
export { hasAccountBesides, listUserIds } from "./users.ts";
