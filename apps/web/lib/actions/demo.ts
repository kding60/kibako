"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth, SIGN_IN_PATH } from "@/lib/server/auth";

/**
 * The demo banner and dialog (spec 09 D11). Both end the visitor's own demo session (allowed for a
 * read-only session: it only removes that session) and leave: "Exit demo" to sign-in, "Sign up" to
 * the sign-up form, which would otherwise send a signed-in visitor straight home.
 */
async function endSession(): Promise<void> {
  await getAuth().api.signOut({ headers: await headers() });
}

export async function exitDemoAction(): Promise<never> {
  await endSession();
  redirect(SIGN_IN_PATH);
}

export async function signUpFromDemoAction(): Promise<never> {
  await endSession();
  redirect("/sign-up");
}
