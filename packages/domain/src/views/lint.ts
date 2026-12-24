// Does a view fit the notes it draws? Every field it names must exist, with a type that use can draw.
import type * as z from "zod";
import { toJsonPointer } from "../json.ts";
import {
  declaredTypes,
  itemsSchema,
  type JsonSchemaNode,
  jsonSchemaOf,
  propertySchema,
  schemaHasType,
} from "../json-schema.ts";
import { fieldRefSegments } from "./get-field.ts";
import { collectFieldRefUses, type FieldExpectation } from "./refs.ts";
import { type ViewConfig, viewConfigSchema } from "./schema.ts";

/**
 * `view_schema`: the view itself is malformed. `field_ref`: a field or item key does not exist.
 * `field_type`: it exists, but this use needs another type.
 */
export type LintRule = "view_schema" | "field_ref" | "field_type";

export interface LintIssue {
  rule: LintRule;
  /** JSON Pointer into the view, after "view". */
  path: string;
  message: string;
}

function isOnly(node: JsonSchemaNode, allowed: string[]): boolean {
  const types = declaredTypes(node).filter((t) => t !== "null");
  return types.length > 0 && types.every((t) => allowed.includes(t));
}

const isString = (node: JsonSchemaNode) => isOnly(node, ["string"]);

function isStringArray(node: JsonSchemaNode): boolean {
  const items = isOnly(node, ["array"]) ? itemsSchema(node) : undefined;
  return items !== undefined && isString(items);
}

function satisfies(node: JsonSchemaNode, expects: FieldExpectation): boolean {
  switch (expects) {
    case "string":
      return isString(node);
    case "number":
      return isOnly(node, ["number", "integer"]);
    case "array":
      return isOnly(node, ["array"]);
    case "string_array":
      return isStringArray(node);
    case "string_or_string_array":
      return isString(node) || isStringArray(node);
    case "photo": {
      const src = propertySchema(node, "src");
      const alt = propertySchema(node, "alt");
      return isOnly(node, ["object"]) && src !== undefined && alt !== undefined;
    }
  }
}

const EXPECTATION_TEXT: Record<FieldExpectation, string> = {
  string: "a string",
  number: "a number",
  array: "an array",
  string_array: "an array of strings",
  string_or_string_array: "a string or an array of strings",
  photo: "an image",
};

/** All problems with a view of records that `schema` describes; empty means it can be drawn. */
export function lintView(schema: z.ZodObject, view: ViewConfig): LintIssue[] {
  const parsed = viewConfigSchema.safeParse(view);
  if (!parsed.success)
    return parsed.error.issues.map((issue) => ({
      rule: "view_schema",
      path: `view${toJsonPointer(issue.path)}`,
      message: issue.message,
    }));
  const json = jsonSchemaOf(schema);
  const issues: LintIssue[] = [];
  for (const use of collectFieldRefUses(parsed.data)) {
    const path = `view${use.at}`;
    const report = (rule: LintRule, message: string) => issues.push({ rule, path, message });
    const segments = fieldRefSegments(use.ref);
    let node: JsonSchemaNode | undefined = json;
    for (const segment of segments ?? []) node = node && propertySchema(node, segment);
    if (!segments || !node) {
      report("field_ref", `"${use.ref}" is not one of this type's fields`);
      continue;
    }
    if (use.expects && !satisfies(node, use.expects))
      report("field_type", `"${use.ref}" must be ${EXPECTATION_TEXT[use.expects]} for this view element`);
    if (use.toggle && !schemaHasType(node, "boolean"))
      report("field_type", `toggle target "${use.ref}" must be a boolean`);
    if (use.scalable && !use.itemKeys.some((k) => k.role === "quantity_key"))
      report("field_type", "a scalable checklist requires quantity_key");
    if (use.itemKeys.length === 0) continue;
    const items = itemsSchema(node);
    for (const { role, key } of use.itemKeys) {
      const item = items && propertySchema(items, key);
      if (!item) report("field_ref", `${role} "${key}" is not a property of the items of "${use.ref}"`);
      else if ((role === "checked_key" || role === "done_key") && !schemaHasType(item, "boolean"))
        report("field_type", `${role} "${key}" must be a boolean item property`);
      else if (["label_key", "note_key", "due_key"].includes(role) && !isString(item))
        report("field_type", `${role} "${key}" must be a string item property`);
    }
  }
  return issues;
}
