// Spec 09 on the Better Auth side, on PGlite like security.test.ts: the read-only session marker,
// password login refused for the demo account, the side doors (account, sessions, OAuth consent)
// closed for a read-only session, the entry service over the real session table, and `/demo`.

import { demoSessionEntriesSince } from "@core/db";
import { createTestDb, rowsOf, type TestDb } from "@core/db/testing";
import { DEMO_ENTRY_LIMIT, DemoAccessService, err, ok } from "@core/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Auth, CONSENT_PATH, createAuth } from "@/lib/server/auth";
import { demoAuth, needsReadOnlyGate } from "@/lib/server/demo/auth-plugin";
import { clientAddress, clientKey, clientNetwork } from "@/lib/server/demo/client-key";
import { createDemoEntryHandler, DEMO_RESPONSE_HEADERS } from "@/lib/server/demo/entry-route";
import { createDemoSessionPort } from "@/lib/server/demo/session-port";
import { authApiRoutes } from "@/lib/server/oauth-routes";
import { principalOf } from "@/lib/server/session";

const ORIGIN = "http://localhost:3000";
const BASE = `${ORIGIN}/api/auth`;
const SECRET = "test-secret-".padEnd(48, "x");
const DEMO_EMAIL = "demo@example.com";
const DEMO_PASSWORD = "demo-password-123";

let t: TestDb;
let auth: Auth;
let routes: ReturnType<typeof authApiRoutes>;
let demoUserId: string;
/** A session the demo account had before the demo was switched on (read_only = false). */
let legacyCookie: string;

function cookieOf(res: Response): string {
  return res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
}

async function sessionRows(): Promise<
  Array<{
    read_only: boolean;
    expires_at: string;
    created_at: string;
    ip_address: string | null;
    token: string;
  }>
> {
  return rowsOf(
    await t.ownerDb.execute(
      `select read_only, expires_at::text, created_at::text, ip_address, token from "session" where user_id = '${demoUserId}' order by created_at`,
    ),
  );
}

function post(path: string, body: unknown, cookie?: string): Promise<Response> {
  return routes.POST(
    new Request(`${BASE}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    }),
  );
}

function get(path: string, cookie?: string): Promise<Response> {
  return routes.GET(new Request(`${BASE}${path}`, { headers: cookie ? { cookie } : {} }));
}

/** The key `/demo` stores for an address (never the address itself). */
const key = (ip: string) => clientKey(SECRET, ip) as string;

async function startDemo(ip = key("203.0.113.7")): Promise<string> {
  const now = new Date();
  const res = await auth.api.startDemoSession({
    body: {
      userId: demoUserId,
      ip,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + 3_600_000).toISOString(),
    },
    asResponse: true,
  });
  expect(res.status).toBe(200);
  return cookieOf(res);
}

beforeAll(async () => {
  t = await createTestDb();
  // The demo account exists before the demo is switched on (what `pnpm db:seed` does).
  const plain = createAuth({ db: t.ownerDb, secret: SECRET, baseURL: ORIGIN, appUrl: ORIGIN });
  const signUp = await plain.api.signUpEmail({
    body: { name: "Demo", email: DEMO_EMAIL, password: DEMO_PASSWORD },
    asResponse: true,
  });
  legacyCookie = cookieOf(signUp);
  const other = await plain.api.signUpEmail({
    body: { name: "Ada", email: "ada@example.com", password: "ada-password-123" },
  });
  expect(other.user.email).toBe("ada@example.com");
  const found = await plain.api.getSession({ headers: new Headers({ cookie: legacyCookie }) });
  if (!found) throw new Error("no demo session");
  demoUserId = found.user.id;

  auth = createAuth({
    db: t.ownerDb,
    secret: SECRET,
    baseURL: ORIGIN,
    appUrl: ORIGIN,
    demoEmail: DEMO_EMAIL,
  });
  routes = authApiRoutes(auth);
});
afterAll(async () => {
  await t.close();
});

describe("password login for the demo account (spec 09 D7)", () => {
  it("the right password is refused exactly like a wrong one for an unknown email", async () => {
    const demo = await post("/sign-in/email", { email: DEMO_EMAIL, password: DEMO_PASSWORD });
    const unknown = await post("/sign-in/email", { email: "nobody@example.com", password: DEMO_PASSWORD });
    expect(demo.status).toBe(401);
    expect(demo.status).toBe(unknown.status);
    expect(await demo.json()).toEqual(await unknown.json());
    expect(demo.headers.getSetCookie()).toEqual([]);
    // Case and spaces do not get around it.
    const shouty = await post("/sign-in/email", { email: " Demo@Example.COM ", password: DEMO_PASSWORD });
    expect(shouty.status).toBeGreaterThanOrEqual(400);
    expect(shouty.headers.getSetCookie()).toEqual([]);
  });

  it("sign-up with the demo email answers like any taken email", async () => {
    const demo = await post("/sign-up/email", {
      name: "X",
      email: DEMO_EMAIL,
      password: "another-password-1",
    });
    const taken = await post("/sign-up/email", {
      name: "X",
      email: "ada@example.com",
      password: "another-password-1",
    });
    expect(demo.status).toBe(taken.status);
    expect(await demo.json()).toEqual(await taken.json());
  });

  it("other accounts sign in normally", async () => {
    const res = await post("/sign-in/email", { email: "ada@example.com", password: "ada-password-123" });
    expect(res.status).toBe(200);
  });
});

describe("account linking (spec 09 D7)", () => {
  it("no provider account can be linked to the demo account, implicitly or explicitly", async () => {
    const ctx = await auth.$context;
    // What Better Auth's OAuth callback does when a GitHub account's verified email matches a user.
    const linked = await ctx.internalAdapter.linkAccount({
      userId: demoUserId,
      providerId: "github",
      accountId: "gh-123",
    });
    expect(linked).toBeNull();
    const rows = rowsOf<{ n: number }>(
      await t.ownerDb.execute(
        `select count(*)::int as n from "account" where user_id = '${demoUserId}' and provider_id = 'github'`,
      ),
    );
    expect(rows[0]?.n).toBe(0);
  });

  it("other users can still link accounts", async () => {
    const ctx = await auth.$context;
    const ada = await ctx.internalAdapter.findUserByEmail("ada@example.com");
    if (!ada) throw new Error("no ada");
    const linked = await ctx.internalAdapter.linkAccount({
      userId: ada.user.id,
      providerId: "github",
      accountId: "gh-ada",
    });
    expect(linked?.userId).toBe(ada.user.id);
  });
});

describe("the read-only session (spec 09 D2)", () => {
  it("startDemoSession is server-only: not reachable over HTTP", async () => {
    const res = await post("/demo/start", {
      userId: demoUserId,
      ip: "1.2.3.4",
      createdAt: new Date().toISOString(),
      expiresAt: new Date().toISOString(),
    });
    expect([401, 403, 404]).toContain(res.status);
  });

  it("starts a read-only, browser-session cookie that lives an hour at most", async () => {
    const before = (await sessionRows()).length;
    const cookie = await startDemo();
    expect(cookie).toMatch(/session_token=/);
    const rows = await sessionRows();
    expect(rows.length).toBe(before + 1);
    const row = rows.at(-1);
    expect(row?.read_only).toBe(true);
    const session = await auth.api.getSession({ headers: new Headers({ cookie }) });
    expect(session?.session).toMatchObject({ readOnly: true });
    expect(session?.user.email).toBe(DEMO_EMAIL);
  });

  it("no endpoint can clear the marker", async () => {
    const cookie = await startDemo();
    const res = await post("/update-session", { readOnly: false }, cookie);
    expect(res.status).toBe(403);
    const session = await auth.api.getSession({ headers: new Headers({ cookie }) });
    expect(session?.session).toMatchObject({ readOnly: true });
  });

  it("every other session of the demo account is made read-only and short too", async () => {
    const ctx = await auth.$context;
    const session = await ctx.internalAdapter.createSession(demoUserId, false);
    expect((session as { readOnly?: unknown }).readOnly).toBe(true);
    expect(session.expiresAt.getTime() - session.createdAt.getTime()).toBeLessThanOrEqual(3_600_000);
  });

  it("principalOf: the flag or the demo email makes a read-only principal; over an hour is signed out", () => {
    const user = { id: "u", name: "Demo", email: DEMO_EMAIL };
    const now = new Date("2026-12-01T12:00:00Z");
    const fresh = {
      createdAt: new Date("2026-12-01T11:30:00Z"),
      expiresAt: new Date("2026-12-01T12:30:00Z"),
    };
    expect(principalOf({ session: { ...fresh, readOnly: true }, user }, undefined, now)?.readOnly).toBe(true);
    expect(principalOf({ session: { ...fresh, readOnly: false }, user }, DEMO_EMAIL, now)?.readOnly).toBe(
      true,
    );
    expect(
      principalOf(
        { session: { ...fresh, readOnly: false }, user: { ...user, email: "a@b.c" } },
        DEMO_EMAIL,
        now,
      )?.readOnly,
    ).toBe(false);
    // A pre-demo session of the demo account, a week old with a far expiry: signed out.
    const legacy = {
      readOnly: false,
      createdAt: new Date("2026-11-24T12:00:00Z"),
      expiresAt: new Date("2026-12-31"),
    };
    expect(principalOf({ session: legacy, user }, DEMO_EMAIL, now)).toBeNull();
  });
});

describe("session hygiene (spec 09 D8, D9)", () => {
  it("demo session rows hold a keyed hash of the address, never the address", async () => {
    // Even when a raw address reaches the session hook.
    await startDemo("203.0.113.77");
    const rows = (await sessionRows()).filter((r) => r.read_only);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows)
      expect(row.ip_address === "unknown" || row.ip_address?.startsWith("h:")).toBe(true);
    expect(rows.some((r) => r.ip_address === key("203.0.113.77"))).toBe(true);
  });

  it("a refresh cannot move a demo session past its hour (cookie without the don't-remember marker)", async () => {
    const cookie = (await startDemo())
      .split("; ")
      .filter((c) => !c.includes("dont_remember"))
      .join("; ");
    const before = await auth.api.getSession({ headers: new Headers({ cookie }) });
    const res = await get("/get-session", cookie);
    expect(res.status).toBe(200);
    const after = await auth.api.getSession({ headers: new Headers({ cookie }) });
    if (!before || !after) throw new Error("no session");
    expect(after.session.expiresAt.getTime()).toBeLessThanOrEqual(
      after.session.createdAt.getTime() + 3_600_000,
    );
    expect(after.session.expiresAt.getTime()).toBe(before.session.expiresAt.getTime());
  });

  it("the session update hook caps a refresh of a read-only session at createdAt + 1 h", async () => {
    const cookie = await startDemo();
    const ctx = await auth.$context;
    const plugin = demoAuth({ demoEmail: DEMO_EMAIL, consentPath: CONSENT_PATH });
    const hook = plugin.init(ctx as unknown as Parameters<typeof plugin.init>[0]).options.databaseHooks
      .session.update.before;
    const token = (await sessionRows()).at(-1)?.token as string;
    const sevenDays = new Date(Date.now() + 7 * 86_400_000);
    const context = {
      getSignedCookie: async () => token,
      context: { authCookies: ctx.authCookies, secret: ctx.secret },
    } as unknown as Parameters<typeof hook>[1];
    const result = await hook({ expiresAt: sevenDays }, context);
    const capped = (result as { data: { expiresAt: Date } }).data.expiresAt;
    const session = await auth.api.getSession({ headers: new Headers({ cookie }) });
    expect(capped.getTime()).toBe((session?.session.createdAt.getTime() ?? 0) + 3_600_000);
    // Another account's refresh is untouched.
    const ada = await post("/sign-in/email", { email: "ada@example.com", password: "ada-password-123" });
    const adaToken = decodeURIComponent(cookieOf(ada).split("=")[1] ?? "").split(".")[0];
    const untouched = await hook({ expiresAt: sevenDays }, {
      ...context,
      getSignedCookie: async () => adaToken,
    } as unknown as Parameters<typeof hook>[1]);
    expect(untouched).toBeUndefined();
  });

  it("past its hour a demo session gets nothing from Better Auth, even if expiresAt was moved", async () => {
    const cookie = await startDemo();
    const token = (await sessionRows()).at(-1)?.token as string;
    await t.ownerDb.execute(
      `update "session" set created_at = now() - interval '2 hours', expires_at = now() + interval '1 day' where token = '${token}'`,
    );
    const session = await get("/get-session", cookie);
    expect(await session.json()).toBeNull();
    expect((await get("/list-sessions", cookie)).status).toBe(401);
    expect(await auth.api.getSession({ headers: new Headers({ cookie }) })).toBeNull();
  });
});

describe("side doors are closed for a read-only session (spec 09 D6)", () => {
  let cookie: string;
  beforeAll(async () => {
    cookie = await startDemo();
  });

  const refused: Array<[string, unknown]> = [
    ["/change-password", { currentPassword: DEMO_PASSWORD, newPassword: "new-password-123" }],
    ["/change-email", { newEmail: "mine@example.com" }],
    ["/update-user", { name: "Mine now" }],
    ["/delete-user", {}],
    ["/revoke-sessions", {}],
    ["/revoke-other-sessions", {}],
    ["/link-social", { provider: "github" }],
    ["/oauth2/consent", { accept: true }],
    ["/oauth2/register", { redirect_uris: ["https://claude.ai/cb"], token_endpoint_auth_method: "none" }],
  ];

  for (const [path, body] of refused) {
    it(`POST ${path} → 403 READ_ONLY_DEMO`, async () => {
      const res = await post(path, body, cookie);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ code: "READ_ONLY_DEMO" });
    });
  }

  // Reads that would leak other visitors' sessions, a JWT with the account's name and email, linked
  // accounts or OAuth grants (review blocker, 2026-12-09).
  const refusedGets = [
    "/list-sessions",
    "/token",
    "/list-accounts",
    "/oauth2/get-consents",
    "/oauth2/get-clients",
    "/account-info",
  ];
  for (const path of refusedGets) {
    it(`GET ${path} → 403 READ_ONLY_DEMO`, async () => {
      const res = await get(path, cookie);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ code: "READ_ONLY_DEMO" });
    });
  }

  it("a normal account still lists its own sessions", async () => {
    const signIn = await post("/sign-in/email", { email: "ada@example.com", password: "ada-password-123" });
    const res = await get("/list-sessions", cookieOf(signIn));
    expect(res.status).toBe(200);
  });

  it("a pre-demo session of the demo account is refused the same way (the email decides)", async () => {
    const res = await post("/update-user", { name: "Mine now" }, legacyCookie);
    expect(res.status).toBe(403);
  });

  it("GET /oauth2/authorize sends a demo session to the consent page, never to the client", async () => {
    const query = new URLSearchParams({
      response_type: "code",
      client_id: "any",
      redirect_uri: "https://claude.ai/cb",
      code_challenge: "x".repeat(43),
      code_challenge_method: "S256",
    });
    const res = await get(`/oauth2/authorize?${query}`, cookie);
    expect([302, 303, 307]).toContain(res.status);
    expect(new URL(res.headers.get("location") ?? "", ORIGIN).pathname).toBe(CONSENT_PATH);
  });

  it("reads and sign-out still work", async () => {
    const session = await get("/get-session", cookie);
    expect(session.status).toBe(200);
    const out = await post("/sign-out", {}, cookie);
    expect(out.status).toBe(200);
    expect(await auth.api.getSession({ headers: new Headers({ cookie }) })).toBeNull();
  });

  it("the gate looks at every endpoint but the sessionless ones, whatever the method", () => {
    for (const path of ["/anything-new", "/list-sessions", "/token", "/oauth2/authorize", "/get-session"]) {
      expect(needsReadOnlyGate(path), path).toBe(true);
    }
    for (const path of [
      "/sign-out",
      "/sign-in/email",
      "/sign-up/email",
      "/callback/github",
      "/ok",
      "/error",
    ]) {
      expect(needsReadOnlyGate(path), path).toBe(false);
    }
    expect(needsReadOnlyGate("/.well-known/openid-configuration")).toBe(false);
  });
});

describe("entry service over the session table (spec 09 D8, D9)", () => {
  function service(now: () => Date) {
    return new DemoAccessService({
      port: createDemoSessionPort({
        db: t.ownerDb,
        startSession: async (body) => {
          await auth.api.startDemoSession({ body });
        },
      }),
      clock: { now },
      demoEmail: DEMO_EMAIL,
    });
  }

  it("limits entries per address and lets the next one in once the window passes", async () => {
    const ip = key("198.51.100.20");
    let now = new Date();
    const demo = service(() => now);
    for (let i = 0; i < DEMO_ENTRY_LIMIT.max; i++) expect((await demo.enter({ ip })).ok).toBe(true);
    const limited = await demo.enter({ ip });
    expect(limited).toMatchObject({ ok: false, error: { code: "RATE_LIMITED" } });
    // Another address is not affected.
    expect((await demo.enter({ ip: key("198.51.100.21") })).ok).toBe(true);
    now = new Date(now.getTime() + DEMO_ENTRY_LIMIT.windowSeconds * 1000 + 1000);
    expect((await demo.enter({ ip })).ok).toBe(true);
  });

  it("clean-up deletes expired demo sessions only", async () => {
    const ip = key("198.51.100.30");
    const start = new Date();
    await service(() => start).enter({ ip });
    expect((await demoSessionEntriesSince(t.ownerDb, ip, new Date(start.getTime() - 1000))).count).toBe(1);
    const later = new Date(start.getTime() + 2 * 3_600_000);
    const { deleted } = await service(() => later).cleanup();
    expect(deleted).toBeGreaterThan(0);
    expect((await demoSessionEntriesSince(t.ownerDb, ip, new Date(start.getTime() - 1000))).count).toBe(0);
    // Ada's normal session is untouched.
    const ada = rowsOf<{ n: number }>(
      await t.ownerDb.execute(
        `select count(*)::int as n from "session" s join "user" u on u.id = s.user_id where u.email = 'ada@example.com'`,
      ),
    );
    expect(ada[0]?.n).toBeGreaterThan(0);
  });

  it("a missing demo account is reported, not created", async () => {
    const demo = new DemoAccessService({
      port: createDemoSessionPort({ db: t.ownerDb, startSession: async () => undefined }),
      clock: { now: () => new Date() },
      demoEmail: "missing@example.com",
    });
    expect(await demo.enter({ ip: "1.1.1.1" })).toEqual({
      ok: false,
      error: { code: "DEMO_ACCOUNT_MISSING" },
    });
  });
});

describe("GET /demo (spec 09 §2)", () => {
  const request = (headers: Record<string, string> = {}) => new Request(`${ORIGIN}/demo`, { headers });

  it("404 when the demo is off", async () => {
    const handler = createDemoEntryHandler({
      enabled: () => false,
      enter: async () => ok({}),
      clientKey: () => null,
    });
    const res = await handler(request());
    expect(res.status).toBe(404);
    expect(res.headers.get("x-robots-tag")).toBe(DEMO_RESPONSE_HEADERS["X-Robots-Tag"]);
  });

  it("303 home on success, noindex and no-store; the visitor's address is passed on", async () => {
    let seen: string | null = "";
    const handler = createDemoEntryHandler({
      enabled: () => true,
      enter: async ({ ip }) => {
        seen = ip;
        return ok({});
      },
      clientKey: (headers) => clientKey(SECRET, clientAddress(headers)),
    });
    const res = await handler(request({ "x-forwarded-for": "203.0.113.9, 10.0.0.1" }));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(`${ORIGIN}/`);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(seen).toBe(key("203.0.113.9"));
  });

  it("rate-limited and missing account go to the friendly page", async () => {
    const busy = createDemoEntryHandler({
      enabled: () => true,
      enter: async () => err({ code: "RATE_LIMITED", retryAfterSeconds: 125 }),
      clientKey: () => null,
    });
    expect((await busy(request())).headers.get("location")).toBe(
      `${ORIGIN}/demo/unavailable?reason=busy&minutes=3`,
    );
    const missing = createDemoEntryHandler({
      enabled: () => true,
      enter: async () => err({ code: "DEMO_ACCOUNT_MISSING" }),
      clientKey: () => null,
    });
    expect((await missing(request())).headers.get("location")).toBe(
      `${ORIGIN}/demo/unavailable?reason=missing`,
    );
  });

  it("the address comes from the platform's headers, IP literals only", () => {
    expect(clientAddress(new Headers({ "x-real-ip": "2001:db8::1" }))).toBe("2001:db8::1");
    expect(clientAddress(new Headers({ "x-forwarded-for": "<script>" }))).toBeNull();
    expect(clientAddress(new Headers())).toBeNull();
  });

  it("IPv6 addresses count by their /64; IPv4 by the address; anything else is unknown", () => {
    expect(clientNetwork("2001:db8:0:1::5")).toBe("2001:db8:0:1::/64");
    expect(clientNetwork("2001:0db8:0000:0001:ffff:ffff:ffff:ffff")).toBe("2001:db8:0:1::/64");
    expect(clientNetwork("::1")).toBe("0:0:0:0::/64");
    expect(clientNetwork("::ffff:203.0.113.9")).toBe("203.0.113.9");
    expect(clientNetwork("203.0.113.9")).toBe("203.0.113.9");
    for (const bad of ["999.1.1.1", "1::2::3", "12345::", "1:2:3:4:5:6:7:8:9", "fe80::1%eth0", "", "abc"]) {
      expect(clientNetwork(bad), bad).toBeNull();
    }
    expect(clientKey(SECRET, "2001:db8:0:1::5")).toBe(clientKey(SECRET, "2001:db8:0:1:aaaa::9"));
    expect(clientKey(SECRET, "2001:db8:0:1::5")).not.toBe(clientKey(SECRET, "2001:db8:0:2::5"));
    expect(clientKey(SECRET, null)).toBeNull();
    // Keyed: another secret gives another key, and the key does not contain the address.
    expect(clientKey(SECRET, "203.0.113.9")).not.toBe(
      clientKey("another-secret".padEnd(48, "y"), "203.0.113.9"),
    );
    expect(clientKey(SECRET, "203.0.113.9")).not.toContain("203");
  });
});
