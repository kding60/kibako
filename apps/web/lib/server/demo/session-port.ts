import { type Db, deleteExpiredDemoSessions, demoSessionEntriesSince, findUserIdByEmail } from "@core/db";
import type { DemoSessionPort } from "@core/domain";

/**
 * `DemoSessionPort` over Better Auth's tables (owner connection; app_user has no access to them).
 * Starting a session goes through the demo plugin's server-only endpoint, so Better Auth creates the
 * row and sets its signed cookie (via `nextCookies()` inside a Next request).
 */
export interface DemoSessionPortDeps {
  db: Db;
  startSession: (body: { userId: string; ip: string; createdAt: string; expiresAt: string }) => Promise<void>;
}

export function createDemoSessionPort(deps: DemoSessionPortDeps): DemoSessionPort<void> {
  return {
    async findAccount(email) {
      const userId = await findUserIdByEmail(deps.db, email);
      return userId ? { userId } : null;
    },
    entriesSince: (ip, since) => demoSessionEntriesSince(deps.db, ip, since),
    deleteExpired: (now, createdBefore) => deleteExpiredDemoSessions(deps.db, now, createdBefore),
    async start({ userId, ip, createdAt, expiresAt }) {
      await deps.startSession({
        userId,
        ip,
        createdAt: createdAt.toISOString(),
        expiresAt: expiresAt.toISOString(),
      });
    },
  };
}
