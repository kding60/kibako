import {
  DEMO_SESSION_TTL_SECONDS,
  isDemoEmail,
  isDemoSessionExpired,
  READ_ONLY_DEMO_MESSAGE,
} from "@core/domain";
import { APIError, BASE_ERROR_CODES, type BetterAuthPlugin } from "better-auth";
import { createAuthEndpoint, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { z } from "zod";
import { CLIENT_KEY_PREFIX, clientKey } from "./client-key.ts";

/**
 * The public demo's Better Auth side (spec 09 D2, D6, D7, D9). Installed always; with no demo email
 * it only gates read-only sessions (of which there are none).
 *
 *  - `startDemoSession` (server-only, never routed over HTTP): a read-only session for the demo
 *    account, as a browser-session cookie.
 *  - `session.create.before`: every session of the demo account is read-only and short, and keeps
 *    a keyed hash of the address instead of the address, whatever created it.
 *  - `session.update.before`: a refresh cannot move a read-only session past its hour.
 *  - `account.create.before`: no account (GitHub or other) can be linked to the demo account.
 *  - before-hooks: password sign-in / sign-up with the demo email answer like any wrong password /
 *    taken email; a read-only session gets **nothing** from Better Auth (GET included) except its
 *    own session, sign-out, or signing in / up as someone else; an expired one gets nothing at all.
 */
export interface DemoAuthOptions {
  /** `DEMO_ACCOUNT_EMAIL` (lower-cased), or undefined when the demo is off. */
  demoEmail: string | undefined;
  /** Where `/oauth2/authorize` sends a read-only session: the consent page, which explains. */
  consentPath: string;
}

/**
 * Endpoints that need no session at all, so the gate does not even look one up: leaving the demo,
 * signing in / up as someone else (password or a provider's callback), health and metadata.
 * `/get-session` is not here: it is allowed for a live read-only session, after the gate's checks.
 */
const SESSIONLESS_PATHS = [
  "/sign-out",
  "/ok",
  "/error",
  "/demo/start",
  // Passkey sign-in as someone else (registering one is gated like everything else).
  "/passkey/generate-authenticate-options",
  "/passkey/verify-authentication",
];
const SESSIONLESS_PREFIXES = ["/sign-in/", "/sign-up/", "/callback/", "/.well-known/"];
/** What a live read-only session may call besides the sessionless endpoints. */
const READ_ONLY_ALLOWED = ["/get-session"];

/** True when the gate must look at the caller's session: every endpoint but the sessionless ones. */
export function needsReadOnlyGate(path: string): boolean {
  return !(SESSIONLESS_PATHS.includes(path) || SESSIONLESS_PREFIXES.some((p) => path.startsWith(p)));
}

/** The refusal a read-only session gets from any other auth endpoint. */
export function readOnlyApiError(): APIError {
  return new APIError("FORBIDDEN", { code: "READ_ONLY_DEMO", message: READ_ONLY_DEMO_MESSAGE });
}

const startBody = z.strictObject({
  userId: z.string().min(1).max(200),
  /** The rate-limit key from `client-key.ts` (`h:…`) or "unknown"; never a raw address. */
  ip: z.string().max(64),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
});

function bodyEmail(body: unknown): unknown {
  return typeof body === "object" && body !== null ? (body as { email?: unknown }).email : undefined;
}

const TTL_MS = DEMO_SESSION_TTL_SECONDS * 1000;

function capFor(createdAt: Date): Date {
  return new Date(createdAt.getTime() + TTL_MS);
}

export function demoAuth(options: DemoAuthOptions) {
  const { demoEmail } = options;
  const isReadOnly = (session: { readOnly?: unknown }, email: unknown) =>
    session.readOnly === true || isDemoEmail(demoEmail, email);

  return {
    id: "kibako-demo",
    init(ctx) {
      const secret = ctx.secret;
      return {
        options: {
          databaseHooks: {
            account: {
              create: {
                // No new login method for the demo account while the demo is on: Better Auth links a
                // provider account (GitHub) to an existing user by its verified email, so whoever
                // controls a GitHub account with the demo email could otherwise attach it. Refused
                // here for implicit linking, `/link-social` and anything else; Better Auth answers
                // "unable to link account". Other users' linking is untouched.
                async before(account) {
                  if (!demoEmail) return;
                  const user = await ctx.internalAdapter.findUserById(account.userId);
                  if (isDemoEmail(demoEmail, user?.email)) return false;
                },
              },
            },
            session: {
              create: {
                async before(session) {
                  if (!demoEmail) return;
                  const user = await ctx.internalAdapter.findUserById(session.userId);
                  if (!isDemoEmail(demoEmail, user?.email)) return;
                  // Every session of the demo account is read-only, lives at most an hour, and holds
                  // no raw address (the entry endpoint passes an already keyed one).
                  const createdAt = session.createdAt instanceof Date ? session.createdAt : new Date();
                  const cap = capFor(createdAt);
                  const expiresAt =
                    session.expiresAt instanceof Date && session.expiresAt < cap ? session.expiresAt : cap;
                  const ip = typeof session.ipAddress === "string" ? session.ipAddress : "";
                  const ipAddress =
                    ip === "unknown" || ip.startsWith(CLIENT_KEY_PREFIX)
                      ? ip
                      : (clientKey(secret, ip) ?? "unknown");
                  return { data: { ...session, readOnly: true, expiresAt, ipAddress } };
                },
              },
              update: {
                // D9: Better Auth refreshes a session cookie that lacks its "don't remember" marker by
                // moving expiresAt to now + 7 days. For a read-only session the move is capped at its
                // hour. The update carries no row id, so the session is found from the request's cookie
                // (refreshes happen only inside a request for that session).
                async before(data, context) {
                  if (!(data.expiresAt instanceof Date) || !context) return;
                  const token = await context.getSignedCookie(
                    context.context.authCookies.sessionToken.name,
                    context.context.secret,
                  );
                  if (!token) return;
                  const found = await ctx.internalAdapter.findSession(token);
                  if (!found || !isReadOnly(found.session as { readOnly?: unknown }, found.user.email))
                    return;
                  const cap = capFor(found.session.createdAt);
                  return {
                    data: { ...data, expiresAt: new Date(Math.min(data.expiresAt.getTime(), cap.getTime())) },
                  };
                },
              },
            },
          },
        },
      };
    },
    endpoints: {
      startDemoSession: createAuthEndpoint(
        "/demo/start",
        { method: "POST", body: startBody, metadata: { SERVER_ONLY: true } },
        async (ctx) => {
          const { userId, ip, createdAt, expiresAt } = ctx.body;
          const user = await ctx.context.internalAdapter.findUserById(userId);
          if (!user) throw new APIError("NOT_FOUND", { message: "No such account" });
          const session = await ctx.context.internalAdapter.createSession(
            userId,
            true,
            { readOnly: true, ipAddress: ip, createdAt: new Date(createdAt), expiresAt: new Date(expiresAt) },
            true,
          );
          await setSessionCookie(ctx, { session, user }, true);
          return ctx.json({ ok: true });
        },
      ),
    },
    hooks: {
      before: [
        {
          // D7: no password sign-in or sign-up with the demo email, answered like any other miss.
          matcher: (ctx) =>
            (ctx.path === "/sign-in/email" || ctx.path === "/sign-up/email") &&
            isDemoEmail(demoEmail, bodyEmail(ctx.body)),
          handler: createAuthMiddleware(async (ctx) => {
            const password = (ctx.body as { password?: unknown }).password;
            if (ctx.path === "/sign-in/email") {
              // Better Auth hashes the given password for an unknown email too: same work, same answer.
              if (typeof password === "string" && password.length > 0)
                await ctx.context.password.hash(password);
              throw APIError.from("UNAUTHORIZED", BASE_ERROR_CODES.INVALID_EMAIL_OR_PASSWORD);
            }
            throw APIError.from(
              "UNPROCESSABLE_ENTITY",
              BASE_ERROR_CODES.USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL,
            );
          }),
        },
        {
          // D6: deny by default. A read-only session may read its own session; everything else that
          // looks at a session (GET included: list-sessions, token, list-accounts, consents, …) is
          // refused. Calls without a session cookie (MCP clients' token, register, jwks) pass.
          matcher: (ctx) => needsReadOnlyGate(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            const session = await getSessionFromCtx(ctx, { disableRefresh: true });
            if (!session) return;
            if (!isReadOnly(session.session as { readOnly?: unknown }, session.user.email)) return;
            if (isDemoSessionExpired(session.session, new Date())) {
              // D9: past its hour it counts as signed out everywhere: the endpoint sees no session (the
              // lookup above cached it on the shared context, so drop that too).
              ctx.context.session = null;
              return { context: { headers: new Headers({ cookie: "" }) } };
            }
            if (READ_ONLY_ALLOWED.includes(ctx.path ?? "")) {
              return { context: { query: { ...(ctx.query ?? {}), disableRefresh: true } } };
            }
            if (ctx.path === "/oauth2/authorize") throw ctx.redirect(options.consentPath);
            throw readOnlyApiError();
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
