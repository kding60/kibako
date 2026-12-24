// A record schema as JSON Schema, and the few questions the view checks ask of it.
import * as z from "zod";
import { isPlainObject } from "./json.ts";

export type JsonSchemaNode = Record<string, unknown>;

export function jsonSchemaOf(schema: z.ZodType): JsonSchemaNode {
  return z.toJSONSchema(schema, { io: "input" }) as JsonSchemaNode;
}

function branches(node: JsonSchemaNode): JsonSchemaNode[] {
  const out: JsonSchemaNode[] = [node];
  for (const key of ["anyOf", "oneOf", "allOf"] as const) {
    const list = node[key];
    if (Array.isArray(list)) {
      for (const b of list) if (isPlainObject(b)) out.push(...branches(b));
    }
  }
  return out;
}

/** The schema of property `key` of an object schema (looking through anyOf/oneOf/allOf). */
export function propertySchema(node: JsonSchemaNode, key: string): JsonSchemaNode | undefined {
  for (const b of branches(node)) {
    const props = b.properties;
    if (isPlainObject(props) && Object.hasOwn(props, key) && isPlainObject(props[key])) return props[key];
  }
  return undefined;
}

/** The element schema of an array schema. */
export function itemsSchema(node: JsonSchemaNode): JsonSchemaNode | undefined {
  for (const b of branches(node)) if (isPlainObject(b.items)) return b.items;
  return undefined;
}

/** JSON types a schema admits (`enum` and `const` values count as their type). */
export function declaredTypes(node: JsonSchemaNode): string[] {
  const valueType = (v: unknown) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);
  return branches(node).flatMap((b) => {
    if (typeof b.type === "string") return [b.type];
    if (Array.isArray(b.type)) return b.type.filter((t): t is string => typeof t === "string");
    if (Array.isArray(b.enum)) return b.enum.map(valueType);
    return "const" in b ? [valueType(b.const)] : [];
  });
}

export function schemaHasType(node: JsonSchemaNode, type: string): boolean {
  return declaredTypes(node).includes(type);
}
