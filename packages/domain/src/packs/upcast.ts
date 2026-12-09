import { DomainError, MissingMigrationError } from "../errors.ts";
import type { PackDefinition } from "./types.ts";

/**
 * Lazily upgrade stored data from `fromVersion` to `pack.version` (ADR-11) by applying
 * `migrations[v]` for v = fromVersion .. version-1. Throws MissingMigrationError if a step is missing.
 * The result is not validated; callers run the Validation Gate on it.
 */
export function upcast(
  pack: Pick<PackDefinition, "type" | "version" | "migrations">,
  data: unknown,
  fromVersion: number,
): { data: unknown; version: number } {
  if (!Number.isInteger(fromVersion) || fromVersion < 1 || fromVersion > pack.version) {
    throw new DomainError(
      `Cannot upcast pack "${pack.type}" from version ${fromVersion} (current version ${pack.version})`,
    );
  }
  let current = data;
  for (let v = fromVersion; v < pack.version; v++) {
    const step = pack.migrations?.[v];
    if (!step) throw new MissingMigrationError(pack.type, v);
    current = step(current);
  }
  return { data: current, version: pack.version };
}
