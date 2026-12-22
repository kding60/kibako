// Pack lint (spec 01 §3). Run by definePack (throws on any issue) and over defaultPacks in tests.
import { isPlainObject, toJsonPointer } from "../json.ts";
import { fieldRefSegments } from "../views/get-field.ts";
import { collectFieldRefUses, type FieldExpectation } from "../views/refs.ts";
import { RECORD_REF_KEY, RELATED_FIELD, relatedSchema } from "../views/related.ts";
import { viewConfigSchema } from "../views/schema.ts";
import {
  itemsSchema,
  type JsonSchemaNode,
  packJsonSchema,
  propertySchema,
  schemaHasType,
  visitSchema,
} from "./json-schema.ts";
import { PACK_TYPE_PATTERN, type PackDefinition } from "./types.ts";

/**
 * Rule codes, in spec order:
 * 1 `identity` — slug, version, titleField/identityFields are top-level string-typed schema keys;
 *   `fieldHints` keys are top-level schema keys with non-empty text; `dashboardLead` is not blank;
 *   `keywordFields` are top-level keys whose schema stores a string / string[] trimmed and lowercase
 * 2 `view_schema` — the view parses with viewConfigSchema
 * 3 `field_ref` — every view field ref (and array item key) resolves in the JSON Schema
 * 4 `field_type` — toggles/checked_key target booleans; scalable checklists have quantity_key; fields
 *   match their use (renderers number/currency/rating → number, date → string; badge_list → string or
 *   string[]; tag_list/numbered_steps/list → string[], or array with label_key; timeline/checklist →
 *   array; label_key/note_key → string item properties)
 * 5 `migrations` — migration keys are exactly 1..version-1
 * 6 `strict_schema` — every object schema has additionalProperties: false
 * 7 `form` — when a form layout marks sections `essential`, every required top-level field is in one
 *   (the quick "New" sheet shows only those). Unknown, nested and repeated form fields are reported by
 *   rules 2 and 3.
 * 8 `related` — a top-level `related` is the shared `relatedSchema` (links between records; the starter
 *   packs' tests require every one to declare it), no other property is named `record_id` (reserved
 *   for record references), and the view does not place `related` (the record page shows links).
 */
export type LintRule =
  | "identity"
  | "view_schema"
  | "field_ref"
  | "field_type"
  | "migrations"
  | "strict_schema"
  | "form"
  | "related";

export interface LintIssue {
  rule: LintRule;
  /** Where the problem is: a pack property, or a JSON Pointer into the view / JSON Schema. */
  path: string;
  message: string;
}

function lintIdentity(pack: PackDefinition, json: JsonSchemaNode | undefined, issues: LintIssue[]): void {
  if (!PACK_TYPE_PATTERN.test(pack.type)) {
    issues.push({
      rule: "identity",
      path: "type",
      message: `"${pack.type}" must match ${PACK_TYPE_PATTERN}`,
    });
  }
  if (!Number.isInteger(pack.version) || pack.version < 1) {
    issues.push({
      rule: "identity",
      path: "version",
      message: `version must be an integer >= 1, got ${pack.version}`,
    });
  }
  const keys = new Set(Object.keys(pack.schema.shape));
  const check = (field: string, path: string) => {
    if (!keys.has(field)) {
      issues.push({ rule: "identity", path, message: `"${field}" is not a top-level schema key` });
      return;
    }
    const node = json && propertySchema(json, field);
    if (json && !(node && isStringOnly(node))) {
      issues.push({ rule: "identity", path, message: `"${field}" must be a string field` });
    }
  };
  check(pack.titleField, "titleField");
  for (const [field, hint] of Object.entries(pack.fieldHints ?? {})) {
    if (!keys.has(field)) {
      issues.push({
        rule: "identity",
        path: `fieldHints/${field}`,
        message: `"${field}" is not a top-level schema key`,
      });
    } else if (hint.trim() === "") {
      issues.push({ rule: "identity", path: `fieldHints/${field}`, message: "A hint cannot be empty" });
    }
  }
  pack.identityFields.forEach((field, i) => {
    check(field, `identityFields/${i}`);
  });
  if (pack.dashboardLead !== undefined && pack.dashboardLead.trim() === "") {
    issues.push({ rule: "identity", path: "dashboardLead", message: "The dashboard lead cannot be empty" });
  }
  (pack.keywordFields ?? []).forEach((field, i) => {
    const path = `keywordFields/${i}`;
    const fieldSchema = pack.schema.shape[field];
    if (!fieldSchema) {
      issues.push({ rule: "identity", path, message: `"${field}" is not a top-level schema key` });
    } else if (!normalisesKeywords(fieldSchema)) {
      issues.push({
        rule: "identity",
        path,
        message: `"${field}" must be a string or string[] that the schema trims and lowercases`,
      });
    }
  });
}

/** Probe: does the field schema turn " Ab " (or [" Ab "]) into "ab" (["ab"])? */
function normalisesKeywords(fieldSchema: {
  safeParse: (value: unknown) => { success: boolean; data?: unknown };
}): boolean {
  const one = fieldSchema.safeParse(" Ab ");
  if (one.success) return one.data === "ab";
  const many = fieldSchema.safeParse([" Ab "]);
  return many.success && Array.isArray(many.data) && many.data.length === 1 && many.data[0] === "ab";
}

const NUMERIC = ["number", "integer"];

/** Every non-null branch of the schema is a string (null allowed: an empty field renders nothing). */
function isStringOnly(node: JsonSchemaNode): boolean {
  const types = declaredTypes(node).filter((t) => t !== "null");
  return types.length > 0 && types.every((t) => t === "string");
}

/** JSON types a schema node admits (looking through anyOf / oneOf; `enum` / `const` values count). */
function declaredTypes(node: JsonSchemaNode): string[] {
  const out: string[] = [];
  const valueType = (v: unknown) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);
  const visit = (b: unknown) => {
    if (!isPlainObject(b)) return;
    if (typeof b.type === "string") {
      out.push(b.type);
    } else if (Array.isArray(b.type)) {
      for (const t of b.type) if (typeof t === "string") out.push(t);
    } else if (Array.isArray(b.enum)) {
      out.push(...b.enum.map(valueType));
    } else if ("const" in b) {
      out.push(valueType(b.const));
    }
    for (const key of ["anyOf", "oneOf"] as const) {
      const list = b[key];
      if (Array.isArray(list)) for (const x of list) visit(x);
    }
  };
  visit(node);
  return out;
}

function isArrayOf(node: JsonSchemaNode, item: (n: JsonSchemaNode) => boolean): boolean {
  if (!isOnly(node, ["array"])) return false;
  const items = itemsSchema(node);
  return items !== undefined && item(items);
}

function isOnly(node: JsonSchemaNode, allowed: string[]): boolean {
  const types = declaredTypes(node).filter((t) => t !== "null");
  return types.length > 0 && types.every((t) => allowed.includes(t));
}

function satisfies(node: JsonSchemaNode, expects: FieldExpectation): boolean {
  switch (expects) {
    case "string":
      return isStringOnly(node);
    case "number":
      return isOnly(node, NUMERIC);
    case "array":
      return isOnly(node, ["array"]);
    case "string_array":
      return isArrayOf(node, isStringOnly);
    case "string_or_string_array":
      return isStringOnly(node) || isArrayOf(node, isStringOnly);
    case "photo": {
      if (!isOnly(node, ["object"])) return false;
      const src = propertySchema(node, "src");
      const alt = propertySchema(node, "alt");
      return src !== undefined && alt !== undefined && isStringOnly(src) && isStringOnly(alt);
    }
  }
}

const EXPECTATION_TEXT: Record<FieldExpectation, string> = {
  string: "a string",
  number: "a number",
  array: "an array",
  string_array: "an array of strings",
  string_or_string_array: "a string or an array of strings",
  photo: "a photo object ({ src, alt })",
};

function lintMigrations(pack: PackDefinition, issues: LintIssue[]): void {
  const actual = Object.keys(pack.migrations ?? {})
    .map(Number)
    .sort((a, b) => a - b);
  const expected = Array.from({ length: Math.max(0, pack.version - 1) }, (_, i) => i + 1);
  const same = actual.length === expected.length && actual.every((v, i) => v === expected[i]);
  if (!same) {
    issues.push({
      rule: "migrations",
      path: "migrations",
      message: `migration keys must be exactly [${expected.join(", ")}] for version ${pack.version}, got [${actual.join(", ")}]`,
    });
  }
}

function lintStrict(json: JsonSchemaNode, issues: LintIssue[]): void {
  visitSchema(json, (node, pointer) => {
    const isObject = node.type === "object" || node.properties !== undefined;
    if (isObject && node.additionalProperties !== false) {
      issues.push({
        rule: "strict_schema",
        path: pointer || "/",
        message:
          "object schema must be strict (use .strict() / z.strictObject so additionalProperties is false)",
      });
    }
  });
}

function lintView(pack: PackDefinition, json: JsonSchemaNode | undefined, issues: LintIssue[]): void {
  const parsed = viewConfigSchema.safeParse(pack.view);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      issues.push({ rule: "view_schema", path: `view${toJsonPointer(issue.path)}`, message: issue.message });
    }
    return;
  }
  if (!json) return;
  for (const use of collectFieldRefUses(parsed.data)) {
    const at = `view${use.at}`;
    const segments = fieldRefSegments(use.ref);
    let node: JsonSchemaNode | undefined = json;
    for (const segment of segments ?? []) node = node && propertySchema(node, segment);
    if (!segments || !node) {
      issues.push({ rule: "field_ref", path: at, message: `"${use.ref}" does not exist in the pack schema` });
      continue;
    }
    if (use.expects && !satisfies(node, use.expects)) {
      issues.push({
        rule: "field_type",
        path: at,
        message: `"${use.ref}" must be ${EXPECTATION_TEXT[use.expects]} for this view element`,
      });
    }
    if (use.toggle && !schemaHasType(node, "boolean")) {
      issues.push({ rule: "field_type", path: at, message: `toggle target "${use.ref}" must be a boolean` });
    }
    if (use.scalable && !use.itemKeys.some((k) => k.role === "quantity_key")) {
      issues.push({ rule: "field_type", path: at, message: "a scalable checklist requires quantity_key" });
    }
    if (use.itemKeys.length === 0) continue;
    const items = itemsSchema(node);
    for (const { role, key } of use.itemKeys) {
      const keySchema = items && propertySchema(items, key);
      if (!keySchema) {
        issues.push({
          rule: "field_ref",
          path: at,
          message: `${role} "${key}" is not a property of the items of "${use.ref}"`,
        });
        continue;
      }
      if ((role === "checked_key" || role === "done_key") && !schemaHasType(keySchema, "boolean")) {
        issues.push({
          rule: "field_type",
          path: at,
          message: `${role} "${key}" must be a boolean item property`,
        });
      }
      if ((role === "label_key" || role === "note_key") && !isStringOnly(keySchema)) {
        issues.push({
          rule: "field_type",
          path: at,
          message: `${role} "${key}" must be a string item property`,
        });
      }
      if (role === "due_key" && !isStringOnly(keySchema)) {
        issues.push({
          rule: "field_type",
          path: at,
          message: `due_key "${key}" must be a string (date) item property`,
        });
      }
    }
  }
}

function lintForm(pack: PackDefinition, json: JsonSchemaNode | undefined, issues: LintIssue[]): void {
  const parsed = viewConfigSchema.safeParse(pack.view);
  const form = parsed.success ? parsed.data.form : undefined;
  if (!form || !json) return;
  const required = Array.isArray(json.required) ? json.required : [];
  form.hidden?.forEach((ref, i) => {
    const key = ref.slice("data.".length);
    if (required.includes(key)) {
      issues.push({
        rule: "form",
        path: `view/form/hidden/${i}`,
        message: `required field "${key}" cannot be hidden from the forms`,
      });
    }
  });
  const essential = form.sections.filter((s) => s.essential === true);
  if (essential.length === 0) return;
  const shown = new Set(essential.flatMap((s) => s.fields.map((f) => f.slice("data.".length))));
  for (const key of required) {
    if (typeof key === "string" && !shown.has(key)) {
      issues.push({
        rule: "form",
        path: "view/form/sections",
        message: `required field "${key}" must be in an essential form section`,
      });
    }
  }
}

/**
 * `coverLookup` (2026-12-11): the fields it names are top-level strings (other titles: a string list),
 * and each provider key is one of the kind field's values.
 */
function lintCoverLookup(pack: PackDefinition, json: JsonSchemaNode | undefined, issues: LintIssue[]): void {
  const spec = pack.coverLookup;
  if (!spec || !json) return;
  const named = {
    kindField: spec.kindField,
    titleField: spec.titleField,
    creatorField: spec.creatorField,
    yearField: spec.yearField,
  };
  for (const [key, field] of Object.entries(named)) {
    if (field === undefined) continue;
    const node = propertySchema(json, field);
    if (!node || !satisfies(node, "string")) {
      issues.push({
        rule: "field_type",
        path: `coverLookup/${key}`,
        message: `"${field}" must be a top-level string field`,
      });
    }
  }
  if (spec.otherTitlesField !== undefined) {
    const node = propertySchema(json, spec.otherTitlesField);
    if (!node || !satisfies(node, "string_array")) {
      issues.push({
        rule: "field_type",
        path: "coverLookup/otherTitlesField",
        message: `"${spec.otherTitlesField}" must be a top-level list of strings`,
      });
    }
  }
  const kinds = propertySchema(json, spec.kindField)?.enum;
  if (Array.isArray(kinds)) {
    for (const value of Object.keys(spec.providers)) {
      if (!kinds.includes(value)) {
        issues.push({
          rule: "field_type",
          path: `coverLookup/providers/${value}`,
          message: `"${value}" is not a value of "${spec.kindField}"`,
        });
      }
    }
  }
}

/** `sourceLink` (spec 08): a top-level string field and, optionally, a top-level photo field. */
function lintSourceLink(pack: PackDefinition, json: JsonSchemaNode | undefined, issues: LintIssue[]): void {
  const link = pack.sourceLink;
  if (!link || !json) return;
  const field = propertySchema(json, link.field);
  if (!field) {
    issues.push({
      rule: "identity",
      path: "sourceLink/field",
      message: `"${link.field}" is not a top-level schema key`,
    });
  } else if (!satisfies(field, "string")) {
    issues.push({
      rule: "identity",
      path: "sourceLink/field",
      message: `"${link.field}" must be a string field`,
    });
  }
  if (link.photoField !== undefined) {
    const photo = propertySchema(json, link.photoField);
    if (!photo || !satisfies(photo, "photo")) {
      issues.push({
        rule: "identity",
        path: "sourceLink/photoField",
        message: `"${link.photoField}" must be a top-level photo field ({ src, alt })`,
      });
    }
  }
}

/** `agentContext` (2026-12-21): a top-level boolean, and optional top-level string fields. */
function lintAgentContext(pack: PackDefinition, json: JsonSchemaNode | undefined, issues: LintIssue[]): void {
  const spec = pack.agentContext;
  if (!spec || !json) return;
  const flag = propertySchema(json, spec.field);
  if (!flag || !isOnly(flag, ["boolean"])) {
    issues.push({
      rule: "field_type",
      path: "agentContext/field",
      message: `"${spec.field}" must be a top-level boolean field`,
    });
  }
  for (const key of ["kindField", "detailsField"] as const) {
    const field = spec[key];
    if (field === undefined) continue;
    const node = propertySchema(json, field);
    if (!node || !isStringOnly(node)) {
      issues.push({
        rule: "field_type",
        path: `agentContext/${key}`,
        message: `"${field}" must be a top-level string field`,
      });
    }
  }
}

function lintRelated(pack: PackDefinition, json: JsonSchemaNode | undefined, issues: LintIssue[]): void {
  const declared = pack.schema.shape[RELATED_FIELD];
  if (declared !== undefined && declared !== relatedSchema) {
    issues.push({
      rule: "related",
      path: `schema/${RELATED_FIELD}`,
      message: `"${RELATED_FIELD}" is reserved for links between records: declare it as relatedSchema (from @core/domain)`,
    });
  }
  if (json) {
    const own = `/properties/${RELATED_FIELD}`;
    visitSchema(json, (node, pointer) => {
      if (pointer.startsWith(own)) return;
      if (isPlainObject(node.properties) && Object.hasOwn(node.properties, RECORD_REF_KEY)) {
        issues.push({
          rule: "related",
          path: `${pointer}/properties/${RECORD_REF_KEY}`,
          message: `"${RECORD_REF_KEY}" is reserved for record references (relatedSchema)`,
        });
      }
    });
  }
  const ref = `data.${RELATED_FIELD}`;
  for (const use of collectFieldRefUses(pack.view)) {
    // As a table column it lists the connected records by name; anywhere else it would print raw ids.
    if (use.ref === ref && use.at.startsWith("/collection/table/columns/")) continue;
    if (use.ref === ref || use.ref.startsWith(`${ref}.`)) {
      issues.push({
        rule: "related",
        path: use.at,
        message: `the view must not place "${ref}": outside a table column, links are shown for it`,
      });
    }
  }
}

/** All problems with a pack definition; empty means the pack is valid. */
export function lintPack(pack: PackDefinition): LintIssue[] {
  const issues: LintIssue[] = [];
  let json: JsonSchemaNode | undefined;
  let jsonError: LintIssue | undefined;
  try {
    json = packJsonSchema(pack.schema);
  } catch (error) {
    jsonError = {
      rule: "strict_schema",
      path: "schema",
      message: `schema cannot be represented as JSON Schema: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  lintIdentity(pack, json, issues);
  if (jsonError) issues.push(jsonError);
  lintView(pack, json, issues);
  lintForm(pack, json, issues);
  lintMigrations(pack, issues);
  lintSourceLink(pack, json, issues);
  lintCoverLookup(pack, json, issues);
  lintAgentContext(pack, json, issues);
  lintRelated(pack, json, issues);
  if (json) lintStrict(json, issues);
  return issues;
}
