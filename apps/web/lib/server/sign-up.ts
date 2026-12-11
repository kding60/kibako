import "server-only";
import { cache } from "react";
import { ownerAccountExists } from "./auth.ts";
import { demoEnabled } from "./demo/service.ts";
import { getEnv, signUpPolicy } from "./env.ts";

/**
 * What the sign-in and sign-up pages offer (`SIGN_UP`, see env.ts):
 *  - `open`: anyone may create an account (a hosted, multi-user deployment);
 *  - `first-run`: single owner, not created yet: the next sign-up makes the owner;
 *  - `closed`: single owner, who exists: sign-in only; or a showcase (below), which has no accounts.
 * Better Auth enforces the same rule on every sign-up (auth.ts); this only shapes the pages.
 */
export type SignUpState = "open" | "first-run" | "closed";

/** Once the owner exists it stays: no need to ask the database again in this process. */
let ownerSeen = false;

/**
 * A public showcase: the demo is on and sign-up is single-owner. It has no accounts of its own, so
 * there is nothing to sign in or up to: `/` is the landing page, `/sign-in` and `/sign-up` go back
 * there, and Better Auth refuses every sign-up (auth.ts). A hosted multi-user server
 * (`SIGN_UP=open`) may run a demo too and keeps its sign-in.
 */
export function isShowcase(): boolean {
  return demoEnabled() && signUpPolicy(getEnv()) === "owner";
}

export const getSignUpState = cache(async (): Promise<SignUpState> => {
  if (signUpPolicy(getEnv()) === "open") return "open";
  if (isShowcase()) return "closed";
  if (ownerSeen) return "closed";
  ownerSeen = await ownerAccountExists();
  return ownerSeen ? "closed" : "first-run";
});
