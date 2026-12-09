import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth, SIGN_IN_PATH } from "./auth.ts";

/**
 * Seam between auth (owned by M4a) and dashboard (M4b). Signatures are fixed.
 */
export interface SessionUser {
  id: string;
  name: string;
  email: string;
}

/** Returns the signed-in user or null. Never throws for "no session". */
export async function getSessionUser(): Promise<SessionUser | null> {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) return null;
  const { id, name, email } = session.user;
  return { id, name, email };
}

/** Returns the signed-in user or redirects to /sign-in. For RSC pages and server actions. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect(SIGN_IN_PATH);
  return user;
}
