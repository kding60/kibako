// Spec 09 D8/D9: entry rules for the public demo (enabled, account, rate limit, lifetime, clean-up).
import { describe, expect, it } from "vitest";
import {
  DEMO_ENTRY_LIMIT,
  DEMO_SESSION_TTL_SECONDS,
  DEMO_UNKNOWN_CLIENT_LIMIT,
  DemoAccessService,
  type DemoSessionPort,
  isDemoEmail,
  isDemoSessionExpired,
  UNKNOWN_CLIENT_KEY,
} from "../../src/index.ts";
import { fixedClock } from "../../src/testing/index.ts";

interface Row {
  userId: string;
  ip: string;
  createdAt: Date;
  expiresAt: Date;
}

function fakePort(accounts: Record<string, string> = { "demo@example.com": "demo-user" }) {
  const rows: Row[] = [];
  const port: DemoSessionPort<string> = {
    findAccount: async (email) => (accounts[email] ? { userId: accounts[email] } : null),
    entriesSince: async (ip, since) => {
      const hits = rows.filter((r) => r.ip === ip && r.createdAt > since);
      const oldest = hits.reduce<Date | null>((o, r) => (!o || r.createdAt < o ? r.createdAt : o), null);
      return { count: hits.length, oldest };
    },
    deleteExpired: async (now, createdBefore) => {
      const before = rows.length;
      for (let i = rows.length - 1; i >= 0; i--) {
        const r = rows[i];
        if (r && (r.expiresAt <= now || r.createdAt <= createdBefore)) rows.splice(i, 1);
      }
      return before - rows.length;
    },
    start: async (input) => {
      rows.push(input);
      return `cookie-${rows.length}`;
    },
  };
  return { port, rows };
}

function service(demoEmail: string | undefined, accounts?: Record<string, string>) {
  const clock = fixedClock("2026-12-08T12:00:00.000Z");
  const { port, rows } = fakePort(accounts);
  return { svc: new DemoAccessService({ port, clock, demoEmail }), clock, rows };
}

describe("DemoAccessService.enter", () => {
  it("is off without DEMO_ACCOUNT_EMAIL", async () => {
    const { svc, rows } = service(undefined);
    expect(svc.enabled).toBe(false);
    expect(await svc.enter({ ip: "1.2.3.4" })).toEqual({ ok: false, error: { code: "DEMO_DISABLED" } });
    expect(service("  ").svc.enabled).toBe(false);
    expect(rows).toHaveLength(0);
  });

  it("reports a missing account instead of crashing", async () => {
    const { svc, rows } = service("demo@example.com", {});
    expect(await svc.enter({ ip: "1.2.3.4" })).toEqual({
      ok: false,
      error: { code: "DEMO_ACCOUNT_MISSING" },
    });
    expect(rows).toHaveLength(0);
  });

  it("starts a one-hour session for the account (email matched case-insensitively)", async () => {
    const { svc, rows, clock } = service("  Demo@Example.com ");
    const r = await svc.enter({ ip: "1.2.3.4" });
    expect(r).toEqual({
      ok: true,
      value: {
        handle: "cookie-1",
        expiresAt: new Date(clock.now().getTime() + DEMO_SESSION_TTL_SECONDS * 1000),
      },
    });
    expect(rows[0]).toMatchObject({ userId: "demo-user", ip: "1.2.3.4", createdAt: clock.now() });
    expect(DEMO_SESSION_TTL_SECONDS).toBe(3600);
  });

  it("allows 10 entries per address per 10 minutes, then says when to come back", async () => {
    const { svc, clock, rows } = service("demo@example.com");
    expect(DEMO_ENTRY_LIMIT).toEqual({ max: 10, windowSeconds: 600 });
    for (let i = 0; i < 10; i++) {
      expect((await svc.enter({ ip: "1.2.3.4" })).ok).toBe(true);
      clock.advance(30_000);
    }
    // 5 minutes after the first: blocked until the first leaves the window (5 more minutes).
    expect(await svc.enter({ ip: "1.2.3.4" })).toEqual({
      ok: false,
      error: { code: "RATE_LIMITED", retryAfterSeconds: 300 },
    });
    // Another address is not affected.
    expect((await svc.enter({ ip: "5.6.7.8" })).ok).toBe(true);
    expect(rows).toHaveLength(11);
    // Once the oldest entry is 10 minutes old, one more fits.
    clock.advance(300_000);
    expect((await svc.enter({ ip: "1.2.3.4" })).ok).toBe(true);
  });

  it("entries without an address share one small global bucket, apart from known addresses", async () => {
    const { svc, rows } = service("demo@example.com");
    for (let i = 0; i < DEMO_UNKNOWN_CLIENT_LIMIT.max; i++)
      expect((await svc.enter({ ip: null })).ok).toBe(true);
    expect(rows.every((r) => r.ip === UNKNOWN_CLIENT_KEY)).toBe(true);
    expect(await svc.enter({ ip: null })).toMatchObject({ ok: false, error: { code: "RATE_LIMITED" } });
    expect((await svc.enter({ ip: "1.2.3.4" })).ok).toBe(true);
  });

  it("sweeps expired demo sessions on every entry, so rows do not pile up", async () => {
    const { svc, clock, rows } = service("demo@example.com");
    for (let i = 0; i < 5; i++) await svc.enter({ ip: `10.0.0.${i}` });
    expect(rows).toHaveLength(5);
    clock.advance(DEMO_SESSION_TTL_SECONDS * 1000);
    await svc.enter({ ip: "10.0.0.9" });
    expect(rows.map((r) => r.ip)).toEqual(["10.0.0.9"]);
    clock.advance(DEMO_SESSION_TTL_SECONDS * 1000);
    expect(await svc.cleanup()).toEqual({ deleted: 1 });
    expect(rows).toHaveLength(0);
  });
});

describe("demo helpers", () => {
  it("isDemoEmail matches only the configured address", () => {
    expect(isDemoEmail("demo@example.com", " DEMO@example.com ")).toBe(true);
    expect(isDemoEmail("demo@example.com", "demo@example.org")).toBe(false);
    expect(isDemoEmail(undefined, "demo@example.com")).toBe(false);
    expect(isDemoEmail("demo@example.com", 42)).toBe(false);
  });

  it("a demo session expires an hour after creation even if expiresAt was moved", () => {
    const createdAt = new Date("2026-12-08T12:00:00Z");
    const later = new Date("2026-12-15T12:00:00Z");
    expect(isDemoSessionExpired({ createdAt, expiresAt: later }, new Date("2026-12-08T12:59:59Z"))).toBe(
      false,
    );
    expect(isDemoSessionExpired({ createdAt, expiresAt: later }, new Date("2026-12-08T13:00:00Z"))).toBe(
      true,
    );
    expect(
      isDemoSessionExpired(
        { createdAt, expiresAt: new Date("2026-12-08T12:30:00Z") },
        new Date("2026-12-08T12:30:00Z"),
      ),
    ).toBe(true);
  });
});
