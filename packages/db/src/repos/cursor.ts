/**
 * Opaque keyset cursor for record lists: base64url(JSON [updatedAtUtcMicros, id]).
 * The timestamp is carried as text with microsecond precision because a JS Date (ms) would lose
 * Postgres' microseconds and break keyset pagination. Anything that does not decode to a real
 * instant + UUID throws InvalidCursorError BEFORE reaching SQL (a bad timestamp cast would abort the
 * transaction with SQLSTATE 22008 instead).
 */
import { InvalidCursorError } from "@core/domain";
import { isUuid } from "./util.ts";

export interface ListCursor {
  /** `YYYY-MM-DDTHH:MM:SS.ffffffZ` (UTC, microseconds). */
  updatedAt: string;
  id: string;
}

const TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

/** Regex shape + a real instant: the millisecond prefix must survive a Date round trip unchanged. */
function isValidTimestamp(ts: string): boolean {
  if (!TS_RE.test(ts)) return false;
  const ms = `${ts.slice(0, 23)}Z`;
  const time = Date.parse(ms);
  return Number.isFinite(time) && new Date(time).toISOString() === ms;
}

export function encodeCursor(c: ListCursor): string {
  return Buffer.from(JSON.stringify([c.updatedAt, c.id]), "utf8").toString("base64url");
}

export function decodeCursor(cursor: string): ListCursor {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    throw new InvalidCursorError();
  }
  if (!Array.isArray(parsed) || parsed.length !== 2) throw new InvalidCursorError();
  const [updatedAt, id] = parsed as unknown[];
  if (typeof updatedAt !== "string" || !isValidTimestamp(updatedAt)) throw new InvalidCursorError();
  if (typeof id !== "string" || !isUuid(id)) throw new InvalidCursorError();
  return { updatedAt, id };
}
