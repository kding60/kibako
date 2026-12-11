import "server-only";
import { isDemoEmail, isDemoSessionExpired } from "@core/domain";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getAuth, SIGN_IN_PATH } from "./auth.ts";
import { getEnv } from "./env.ts";
import { type Principal, principalFor } from "./principal.ts";
import { isShowcase } from "./sign-up.ts";

/**
 * Seam between auth (owned by M4a) and dashboard (M4b). The signed-in user is also the request's
 * principal (spec 09 D4): pass it to `getServices(user)`.
 */
export interface SessionUser extends Principal {
  id: string;
  name: string;
  email: string;
}

/** The fields of a Better Auth session this module reads (`readOnly` is spec 09's column). */
export interface SessionRow {
  readOnly?: boolean | null;
  createdAt: Date;
  expiresAt: Date;
}

/**
 * Spec 09 D2/D9: a session is read-only when its row says so or when it belongs to the demo
 * account while the demo is on (so a session that predates the column cannot write either). A
 * read-only session older than its hour counts as signed out, even if something moved `expiresAt`.
 * Returns null for such an expired session.
 */
export function principalOf(
  session: { session: SessionRow; user: { id: string; name: string; email: string } },
  demoEmail: string | undefined,
  now: Date = new Date(),
): SessionUser | null {
  const readOnly = session.session.readOnly === true || isDemoEmail(demoEmail, session.user.email);
  if (readOnly && isDemoSessionExpired(session.session, now)) return null;
  const { id, name, email } = session.user;
  return { ...principalFor(readOnly), id, name, email };
}

/**
 * Returns the signed-in user or null. Never throws for "no session". Memoized per request (React
 * `cache`), so the layout, its metadata and the page share one session read.
 */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) return null;
  return principalOf(session, getEnv().DEMO_ACCOUNT_EMAIL);
});

/**
 * Returns the signed-in user or redirects: to /sign-in, or on a showcase (no accounts, demo only) to
 * its landing page, e.g. once a demo session has run out. `/welcome`, not `/`: a leftover session
 * cookie would send `/` back to the dashboard. For RSC pages and server actions.
 */
export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect(isShowcase() ? "/welcome" : SIGN_IN_PATH);
  return user;
}
