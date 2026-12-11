"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from "@/lib/server/auth";

/**
 * The demo banner's "Exit demo" (spec 09 D11): ends the visitor's own demo session (allowed for a
 * read-only session: it only removes that session) and goes back to where demo visitors come from:
 * the showcase's landing page, which `/` shows to anyone without a session (next.config.ts). The
 * demo only runs on a showcase, so that page always exists here.
 */
async function endSession(): Promise<void> {
  await getAuth().api.signOut({ headers: await headers() });
}

export async function exitDemoAction(): Promise<never> {
  await endSession();
  redirect("/");
}
