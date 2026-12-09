import type { Clock, IdGenerator } from "../ports.ts";

/** A clock frozen at `start` (default 2026-01-01T00:00:00Z). `advance(ms)` moves it forward; `set` jumps. */
export function fixedClock(start: Date | string = "2026-01-01T00:00:00.000Z"): Clock & {
  advance(ms: number): Date;
  set(date: Date | string): void;
} {
  let current = new Date(start).getTime();
  return {
    now: () => new Date(current),
    advance(ms: number) {
      current += ms;
      return new Date(current);
    },
    set(date: Date | string) {
      current = new Date(date).getTime();
    },
  };
}

/**
 * Deterministic, valid (version 4 shaped) UUIDs: 00000000-0000-4000-8000-000000000001, …0002, …
 * `prefix` (up to 8 hex chars) distinguishes generators, e.g. sequentialIds("aa").
 */
export function sequentialIds(prefix = ""): IdGenerator & { peek(): string } {
  if (!/^[0-9a-f]{0,8}$/.test(prefix))
    throw new Error("sequentialIds prefix must be 0-8 lowercase hex chars");
  let n = 0;
  const format = (i: number) =>
    `${prefix.padStart(8, "0")}-0000-4000-8000-${i.toString(16).padStart(12, "0")}`;
  return {
    uuid: () => format(++n),
    peek: () => format(n + 1),
  };
}

export const systemClock: Clock = { now: () => new Date() };
export const randomIds: IdGenerator = { uuid: () => globalThis.crypto.randomUUID() };
