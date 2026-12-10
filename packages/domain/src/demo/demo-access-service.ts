// The public demo's entry rules (spec 09 D8, D9): who may start a read-only demo session, how often,
// and for how long. The session itself is an adapter concern (Better Auth in the web app), behind
// `DemoSessionPort`; this service never touches tenant data.
import type { Clock } from "../ports.ts";
import { err, ok, type Result } from "../services/result.ts";

/** A demo session lives one hour from creation; a refresh cannot extend it (D9). */
export const DEMO_SESSION_TTL_SECONDS = 60 * 60;

/** At most `max` demo sessions started from one address within `windowSeconds`. */
export const DEMO_ENTRY_LIMIT = { max: 10, windowSeconds: 10 * 60 } as const;

/**
 * Entries whose address is unknown (no trusted address header) share one small global bucket. Behind
 * Vercel's edge every request has an address, so this only covers local runs and a misconfigured
 * proxy: a demo that still opens, but cannot be used to pile up sessions.
 */
export const DEMO_UNKNOWN_CLIENT_LIMIT = { max: 5, windowSeconds: 10 * 60 } as const;

/** The bucket key stored for entries without an address. */
export const UNKNOWN_CLIENT_KEY = "unknown";

export interface DemoEntryStats {
  /** Demo sessions started from this address since the window began. */
  count: number;
  /** When the oldest of them was started (null when none). */
  oldest: Date | null;
}

/**
 * The adapter the web layer implements over its auth tables. `H` is whatever starting a session
 * yields for the caller (e.g. the Set-Cookie headers).
 */
export interface DemoSessionPort<H> {
  /** The demo account by email (case-insensitive), or null when it does not exist. */
  findAccount(email: string): Promise<{ userId: string } | null>;
  /** Read-only sessions started under the address key `ip` strictly after `since`. */
  entriesSince(ip: string, since: Date): Promise<DemoEntryStats>;
  /** Deletes read-only sessions that expired by `now` (by `expiresAt` or by age); returns how many. */
  deleteExpired(now: Date, createdBefore: Date): Promise<number>;
  /** Starts a read-only session for the account. */
  start(input: { userId: string; ip: string; createdAt: Date; expiresAt: Date }): Promise<H>;
}

export type DemoEntryError =
  | { code: "DEMO_DISABLED" }
  | { code: "DEMO_ACCOUNT_MISSING" }
  | { code: "RATE_LIMITED"; retryAfterSeconds: number };

export interface DemoAccessDeps<H> {
  port: DemoSessionPort<H>;
  clock: Clock;
  /** `DEMO_ACCOUNT_EMAIL`; undefined = the demo is off. */
  demoEmail: string | undefined;
  ttlSeconds?: number;
  limit?: { max: number; windowSeconds: number };
  unknownLimit?: { max: number; windowSeconds: number };
}

/** Normalised demo email (trimmed, lower-case), or undefined when the demo is off. */
export function normalizeDemoEmail(email: string | undefined): string | undefined {
  const value = email?.trim().toLowerCase();
  return value ? value : undefined;
}

/** True when `email` is the demo account's (any case, surrounding spaces ignored). */
export function isDemoEmail(demoEmail: string | undefined, email: unknown): boolean {
  const demo = normalizeDemoEmail(demoEmail);
  return demo !== undefined && typeof email === "string" && email.trim().toLowerCase() === demo;
}

/**
 * Whether a read-only session is past its lifetime, by its creation time: a refresh that moved
 * `expiresAt` cannot extend it (D9).
 */
export function isDemoSessionExpired(
  session: { createdAt: Date; expiresAt: Date },
  now: Date,
  ttlSeconds: number = DEMO_SESSION_TTL_SECONDS,
): boolean {
  return (
    session.expiresAt.getTime() <= now.getTime() ||
    session.createdAt.getTime() + ttlSeconds * 1000 <= now.getTime()
  );
}

export class DemoAccessService<H> {
  private readonly ttlMs: number;
  private readonly limit: { max: number; windowSeconds: number };
  private readonly unknownLimit: { max: number; windowSeconds: number };

  constructor(private readonly deps: DemoAccessDeps<H>) {
    this.ttlMs = (deps.ttlSeconds ?? DEMO_SESSION_TTL_SECONDS) * 1000;
    this.limit = deps.limit ?? DEMO_ENTRY_LIMIT;
    this.unknownLimit = deps.unknownLimit ?? DEMO_UNKNOWN_CLIENT_LIMIT;
  }

  get enabled(): boolean {
    return normalizeDemoEmail(this.deps.demoEmail) !== undefined;
  }

  /**
   * Start a read-only demo session for a visitor. `ip` is an opaque key for the visitor's address
   * (the web layer passes a keyed hash of it, an IPv6 address by its /64), or null when unknown.
   */
  async enter(input: { ip: string | null }): Promise<Result<{ handle: H; expiresAt: Date }, DemoEntryError>> {
    const email = normalizeDemoEmail(this.deps.demoEmail);
    if (!email) return err({ code: "DEMO_DISABLED" });
    const account = await this.deps.port.findAccount(email);
    if (!account) return err({ code: "DEMO_ACCOUNT_MISSING" });

    const now = this.deps.clock.now();
    const key = input.ip ?? UNKNOWN_CLIENT_KEY;
    const limit = input.ip === null ? this.unknownLimit : this.limit;
    const windowMs = limit.windowSeconds * 1000;
    const stats = await this.deps.port.entriesSince(key, new Date(now.getTime() - windowMs));
    if (stats.count >= limit.max) {
      const freesAt = (stats.oldest ?? now).getTime() + windowMs;
      return err({
        code: "RATE_LIMITED",
        retryAfterSeconds: Math.max(1, Math.ceil((freesAt - now.getTime()) / 1000)),
      });
    }
    // Sessions must not pile up: every entry sweeps the expired ones (the daily cron does too).
    await this.cleanup();
    const expiresAt = new Date(now.getTime() + this.ttlMs);
    const handle = await this.deps.port.start({
      userId: account.userId,
      ip: key,
      createdAt: now,
      expiresAt,
    });
    return ok({ handle, expiresAt });
  }

  /** Delete expired demo sessions (D9). */
  async cleanup(): Promise<{ deleted: number }> {
    const now = this.deps.clock.now();
    const deleted = await this.deps.port.deleteExpired(now, new Date(now.getTime() - this.ttlMs));
    return { deleted };
  }
}
