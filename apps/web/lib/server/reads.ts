import "server-only";
import { cache } from "react";
import { fieldLabels } from "@/lib/view-utils/schema-form";
import { getServices } from "./container.ts";
import { principalFor } from "./principal.ts";
import type { SessionUser } from "./session.ts";

/**
 * Per-request memoized read helpers (React `cache`). Keyed by primitives `(userId, readOnly, ...)`
 * so `AppLayout` and child pages (`HomePage`, `InboxPage`, `ActivityPage`, `SettingsPage`, …) share
 * one DB read per request instead of issuing duplicate transactions.
 */

const cachedPackSettings = cache((userId: string, readOnly: boolean) =>
  getServices(principalFor(readOnly)).packSettings.list(userId),
);

const cachedCountsByPack = cache((userId: string, readOnly: boolean) =>
  getServices(principalFor(readOnly)).records.countsByPack(userId),
);

const cachedPendingCount = cache((userId: string, readOnly: boolean) =>
  getServices(principalFor(readOnly)).pending.countPending(userId),
);

const cachedPackView = cache((userId: string, readOnly: boolean, packType: string) =>
  getServices(principalFor(readOnly)).views.getView(userId, packType),
);

const cachedPackSchema = cache((userId: string, readOnly: boolean, packType: string) =>
  getServices(principalFor(readOnly)).records.getSchema(userId, packType),
);

export function loadPackSettings(user: Pick<SessionUser, "id" | "readOnly">) {
  return cachedPackSettings(user.id, user.readOnly);
}

export function loadCountsByPack(user: Pick<SessionUser, "id" | "readOnly">) {
  return cachedCountsByPack(user.id, user.readOnly);
}

export function loadPendingCount(user: Pick<SessionUser, "id" | "readOnly">) {
  return cachedPendingCount(user.id, user.readOnly);
}

export function loadPackView(user: Pick<SessionUser, "id" | "readOnly">, packType: string) {
  return cachedPackView(user.id, user.readOnly, packType);
}

export function loadPackSchema(user: Pick<SessionUser, "id" | "readOnly">, packType: string) {
  return cachedPackSchema(user.id, user.readOnly, packType);
}

/**
 * Field labels per pack (`fieldLabels`: schema titles included), for views that only hold field names:
 * the activity feed. A pack whose schema cannot be read falls back to labels derived from the keys.
 */
export async function loadFieldLabels(
  user: Pick<SessionUser, "id" | "readOnly">,
  packTypes: readonly string[],
): Promise<Record<string, Record<string, string>>> {
  const entries = await Promise.all(
    packTypes.map(async (type) => {
      const r = await loadPackSchema(user, type);
      return [type, r.ok ? fieldLabels(r.value.schema) : {}] as const;
    }),
  );
  return Object.fromEntries(entries);
}
