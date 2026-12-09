"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth, SIGN_IN_PATH } from "@/lib/server/auth";

/**
 * Sidebar → "Sign out". Revokes the session row and clears the session cookie (nextCookies()
 * applies Better Auth's Set-Cookie in server actions), then goes to the sign-in page. Safe without
 * a session: Better Auth just clears the cookie. MCP clients hold their own OAuth tokens, so
 * signing out of the dashboard does not disconnect them.
 */
export async function signOutAction(): Promise<never> {
  await getAuth().api.signOut({ headers: await headers() });
  redirect(SIGN_IN_PATH);
}
