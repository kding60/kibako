import { DuplicatePackError, UnknownPackError } from "../errors.ts";
import { type JsonSchemaNode, packJsonSchema } from "./json-schema.ts";
import type { PackDefinition } from "./types.ts";

export interface PackRegistry {
  list(): PackDefinition[];
  get(type: string): PackDefinition | undefined;
  /** Throws UnknownPackError. */
  require(type: string): PackDefinition;
  /** Agent-facing JSON Schema (z.toJSONSchema, input view), cached. Throws UnknownPackError. */
  jsonSchema(type: string): JsonSchemaNode;
}

/** Build a registry; rejects duplicate pack types. Order of `list()` follows the input order. */
export function createPackRegistry(packs: readonly PackDefinition[]): PackRegistry {
  const byType = new Map<string, PackDefinition>();
  for (const pack of packs) {
    if (byType.has(pack.type)) throw new DuplicatePackError(pack.type);
    byType.set(pack.type, pack);
  }
  const all = [...byType.values()];
  const require = (type: string): PackDefinition => {
    const pack = byType.get(type);
    if (!pack) throw new UnknownPackError(type);
    return pack;
  };
  return {
    list: () => [...all],
    get: (type) => byType.get(type),
    require,
    jsonSchema: (type) => packJsonSchema(require(type).schema),
  };
}
