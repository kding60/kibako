// Single-owner sign-up (SIGN_UP=owner): the first account owns the Kibako and sign-up then closes for
// every way in. The demo account does not count as an owner. On PGlite, like security.test.ts.

import { createTestDb, type TestDb } from "@core/db/testing";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createAuth, SHOWCASE_SIGN_UP_MESSAGE, SIGN_UP_CLOSED_MESSAGE } from "@/lib/server/auth";
import { signUpPolicy } from "@/lib/server/env";
import { SESSION_COOKIE_NAMES } from "../../next.config";

const ORIGIN = "http://localhost:3000";
const SECRET = "test-secret-".padEnd(48, "x");
const DEMO_EMAIL = "demo@example.com";

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
});

function authWith(signUp: "owner" | "open", demoEmail?: string) {
  return createAuth({ db: t.ownerDb, secret: SECRET, baseURL: ORIGIN, appUrl: ORIGIN, signUp, demoEmail });
}

function signUp(auth: ReturnType<typeof authWith>, email: string) {
  return auth.api.signUpEmail({
    body: { name: email, email, password: "correct-horse-battery" },
    asResponse: true,
  });
}

describe("SIGN_UP=owner", () => {
  it("lets the first person in, then refuses everyone else with a plain message", async () => {
    const auth = authWith("owner");
    expect((await signUp(auth, "owner@example.com")).status).toBe(200);
    const second = await signUp(auth, "someone@example.com");
    expect(second.status).toBe(403);
    expect(await second.json()).toMatchObject({ message: SIGN_UP_CLOSED_MESSAGE });
  });

  it("with the demo off, a leftover demo account is an account like any other", async () => {
    await t.ownerDb.execute(
      `insert into "user" (id, name, email, email_verified, created_at, updated_at)
       values ('demo', 'Demo', '${DEMO_EMAIL}', true, now(), now())`,
    );
    const auth = authWith("owner");
    expect((await signUp(auth, "owner@example.com")).status).toBe(403);
  });
});

describe("SIGN_UP=open", () => {
  it("lets anyone create an account", async () => {
    const auth = authWith("open");
    expect((await signUp(auth, "a@example.com")).status).toBe(200);
    expect((await signUp(auth, "b@example.com")).status).toBe(200);
  });
});

describe("signUpPolicy", () => {
  it("defaults to owner in production and open elsewhere; an explicit value wins", () => {
    expect(signUpPolicy({ NODE_ENV: "production", SIGN_UP: undefined })).toBe("owner");
    expect(signUpPolicy({ NODE_ENV: "development", SIGN_UP: undefined })).toBe("open");
    expect(signUpPolicy({ NODE_ENV: "test", SIGN_UP: undefined })).toBe("open");
    expect(signUpPolicy({ NODE_ENV: "production", SIGN_UP: "open" })).toBe("open");
    expect(signUpPolicy({ NODE_ENV: "development", SIGN_UP: "owner" })).toBe("owner");
  });
});

describe("a showcase (SIGN_UP=owner with the demo on)", () => {
  it("has no accounts: even the first sign-up is refused", async () => {
    const auth = authWith("owner", DEMO_EMAIL);
    const first = await signUp(auth, "visitor@example.com");
    expect(first.status).toBe(403);
    expect(await first.json()).toMatchObject({ message: SHOWCASE_SIGN_UP_MESSAGE });
  });

  it("a hosted server (SIGN_UP=open) may run a demo and still take sign-ups", async () => {
    const auth = authWith("open", DEMO_EMAIL);
    expect((await signUp(auth, "visitor@example.com")).status).toBe(200);
  });
});

describe("the landing rewrite's cookie names (next.config.ts)", () => {
  it("match Better Auth's session cookie, over http and https", async () => {
    const plain = await createAuth({ db: t.ownerDb, secret: SECRET, baseURL: ORIGIN, appUrl: ORIGIN })
      .$context;
    const secure = await createAuth({
      db: t.ownerDb,
      secret: SECRET,
      baseURL: "https://kibako.example.com",
      appUrl: "https://kibako.example.com",
    }).$context;
    expect([plain.authCookies.sessionToken.name, secure.authCookies.sessionToken.name]).toEqual([
      ...SESSION_COOKIE_NAMES,
    ]);
  });
});
