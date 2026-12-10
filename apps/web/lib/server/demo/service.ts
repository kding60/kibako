import "server-only";
import { findUserEmail } from "@core/db";
import { DemoAccessService, isDemoEmail } from "@core/domain";
import { getAuth } from "../auth.ts";
import { getAuthDb } from "../db.ts";
import { getEnv } from "../env.ts";
import { clientAddress, clientKey } from "./client-key.ts";
import { createDemoSessionPort } from "./session-port.ts";

/** Composition for the public demo (spec 09): the entry service over Better Auth's tables. */
let service: DemoAccessService<void> | undefined;

export function getDemoAccess(): DemoAccessService<void> {
  service ??= new DemoAccessService({
    port: createDemoSessionPort({
      db: getAuthDb(),
      startSession: async (body) => {
        // Server-only endpoint; nextCookies() puts its Set-Cookie on the route's response.
        await getAuth().api.startDemoSession({ body });
      },
    }),
    clock: { now: () => new Date() },
    demoEmail: getEnv().DEMO_ACCOUNT_EMAIL,
  });
  return service;
}

/** The rate-limit key for a `/demo` request: a keyed hash of the visitor's network, or null. */
export function demoClientKey(headers: Headers): string | null {
  return clientKey(getEnv().BETTER_AUTH_SECRET, clientAddress(headers));
}

/** True when `DEMO_ACCOUNT_EMAIL` is set (the demo link and `/demo` exist). */
export function demoEnabled(): boolean {
  return getEnv().DEMO_ACCOUNT_EMAIL !== undefined;
}

/** Daily clean-up (cron) of expired demo sessions. */
export async function cleanupDemoSessions(): Promise<{ demoSessionsDeleted: number }> {
  const { deleted } = await getDemoAccess().cleanup();
  return { demoSessionsDeleted: deleted };
}

/**
 * Spec 09 D13: whether an MCP token's user is the demo account (then the tools get read-only
 * services). Cached briefly per user id: `db:seed --reset` re-creates the account with a new id.
 */
const CACHE_MS = 60_000;
const cache = new Map<string, { readOnly: boolean; at: number }>();

export async function isReadOnlyUserId(userId: string): Promise<boolean> {
  const demoEmail = getEnv().DEMO_ACCOUNT_EMAIL;
  if (!demoEmail) return false;
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.readOnly;
  const readOnly = isDemoEmail(demoEmail, await findUserEmail(getAuthDb(), userId));
  if (cache.size >= 1000) cache.clear();
  cache.set(userId, { readOnly, at: Date.now() });
  return readOnly;
}
