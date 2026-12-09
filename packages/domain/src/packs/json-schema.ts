// JSON Schema generation + small read helpers used by the registry, lint and the Validation Gate.
import { z } from "zod";
import { isPlainObject } from "../json.ts";

export type JsonSchemaNode = Record<string, unknown>;

const cache = new WeakMap<z.ZodType, JsonSchemaNode>();

/**
 * Agent-facing JSON Schema of a pack schema. Uses the *input* view so fields with defaults are optional
 * (that is what an agent may send). Cached per schema instance; callers must not mutate the result.
 */
export function packJsonSchema(schema: z.ZodType): JsonSchemaNode {
  let json = cache.get(schema);
  if (!json) {
    // JSON round trip: z.toJSONSchema builds property nodes with a null prototype, which React refuses
    // to pass from Server to Client Components ("Only plain objects can be passed …", M5 dev check).
    json = JSON.parse(JSON.stringify(z.toJSONSchema(schema, { io: "input" }))) as JsonSchemaNode;
    cache.set(schema, json);
  }
  return json;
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
    if (isPlainObject(props) && Object.hasOwn(props, key) && isPlainObject(props[key])) {
      return props[key];
    }
  }
  return undefined;
}

/** The element schema of an array schema. */
export function itemsSchema(node: JsonSchemaNode): JsonSchemaNode | undefined {
  for (const b of branches(node)) {
    if (isPlainObject(b.items)) return b.items;
  }
  return undefined;
}

/** Walk object properties by key segments; numeric segments step into array items. */
export function schemaAtPath(
  root: JsonSchemaNode,
  path: ReadonlyArray<PropertyKey>,
): JsonSchemaNode | undefined {
  let node: JsonSchemaNode | undefined = root;
  for (const segment of path) {
    if (!node) return undefined;
    node = typeof segment === "number" ? itemsSchema(node) : propertySchema(node, String(segment));
  }
  return node;
}

/** Declared property names of an object schema (through anyOf/oneOf/allOf). */
export function propertyNames(node: JsonSchemaNode): string[] {
  const names = new Set<string>();
  for (const b of branches(node)) {
    if (isPlainObject(b.properties)) for (const k of Object.keys(b.properties)) names.add(k);
  }
  return [...names];
}

export function schemaHasType(node: JsonSchemaNode, type: string): boolean {
  return branches(node).some((b) => b.type === type || (Array.isArray(b.type) && b.type.includes(type)));
}

/** Visit every subschema (properties, items, prefixItems, combinators), depth-first, with a JSON Pointer. */
export function visitSchema(
  node: JsonSchemaNode,
  visit: (node: JsonSchemaNode, pointer: string) => void,
  at = "",
): void {
  visit(node, at);
  if (isPlainObject(node.properties)) {
    for (const [k, v] of Object.entries(node.properties)) {
      if (isPlainObject(v)) visitSchema(v, visit, `${at}/properties/${k}`);
    }
  }
  if (isPlainObject(node.items)) visitSchema(node.items, visit, `${at}/items`);
  for (const key of ["prefixItems", "anyOf", "oneOf", "allOf"] as const) {
    const list = node[key];
    if (Array.isArray(list)) {
      list.forEach((v, i) => {
        if (isPlainObject(v)) visitSchema(v, visit, `${at}/${key}/${i}`);
      });
    }
  }
}
