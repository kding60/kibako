// Pure helpers behind the JSON-Schema-driven edit form (spec 05 §4). No React.
import { isPlainObject } from "./objects";

export type SchemaNode = Record<string, unknown>;

export type FieldKind =
  | { kind: "enum"; options: string[] }
  | { kind: "string"; multiline: boolean; inputType: "text" | "date" | "url" }
  | { kind: "number"; integer: boolean }
  | { kind: "rating"; max: number } // a whole-number `rating` from 1 to 3–10: picked as stars
  | { kind: "boolean" }
  | { kind: "tags" } // string[] with short items
  | { kind: "string_list" } // string[] with long items (steps)
  | { kind: "object_list"; item: SchemaNode }
  | { kind: "object"; node: SchemaNode }
  | { kind: "photo" } // an uploaded photo `{ src: "/media/<id>", alt, credit? }` (spec 07)
  | { kind: "unsupported" };

const MULTILINE_NAMES = new Set(["notes", "personal_tweaks", "summary", "description"]);

/** Resolve the first non-null branch of anyOf/oneOf. */
export function effectiveNode(node: SchemaNode): SchemaNode {
  for (const key of ["anyOf", "oneOf"] as const) {
    const list = node[key];
    if (Array.isArray(list)) {
      const branch = list.find((b) => isPlainObject(b) && b.type !== "null");
      if (isPlainObject(branch)) return { ...branch, description: node.description ?? branch.description };
    }
  }
  return node;
}

/**
 * A photo value (`photoValueSchema`, spec 07): an object whose `src` is constrained to the app's
 * `/media/<id>` paths. Recognised by shape, not by field name, so any pack's photo gets the control.
 */
export function isPhotoNode(raw: SchemaNode): boolean {
  const node = effectiveNode(raw);
  if (node.type !== "object" || !isPlainObject(node.properties)) return false;
  const src = node.properties.src;
  return (
    isPlainObject(src) &&
    typeof src.pattern === "string" &&
    src.pattern.startsWith("^\\/media\\/") &&
    isPlainObject(node.properties.alt)
  );
}

/** Top-level fields of a pack schema that hold a photo. */
export function photoFields(schema: SchemaNode): string[] {
  return properties(schema)
    .filter(([, node]) => isPhotoNode(node))
    .map(([name]) => name);
}

export function fieldKind(name: string, raw: SchemaNode): FieldKind {
  if (isPhotoNode(raw)) return { kind: "photo" };
  const node = effectiveNode(raw);
  const type = node.type;
  if (Array.isArray(node.enum) && node.enum.every((v) => typeof v === "string")) {
    return { kind: "enum", options: node.enum as string[] };
  }
  if (type === "string") {
    const max = typeof node.maxLength === "number" ? node.maxLength : Number.POSITIVE_INFINITY;
    // No maxLength (pattern- or format-constrained strings: dates, URLs) is a single line.
    const multiline = MULTILINE_NAMES.has(name) || (Number.isFinite(max) && max > 300);
    const inputType = node.format === "date" ? "date" : node.format === "uri" ? "url" : "text";
    return { kind: "string", multiline, inputType };
  }
  if (
    name === "rating" &&
    type === "integer" &&
    node.minimum === 1 &&
    typeof node.maximum === "number" &&
    node.maximum >= 3 &&
    node.maximum <= 10
  ) {
    return { kind: "rating", max: node.maximum };
  }
  if (type === "number" || type === "integer") return { kind: "number", integer: type === "integer" };
  if (type === "boolean") return { kind: "boolean" };
  if (type === "array" && isPlainObject(node.items)) {
    const item = effectiveNode(node.items);
    if (item.type === "string") {
      const max = typeof item.maxLength === "number" ? item.maxLength : 0;
      return max > 300 ? { kind: "string_list" } : { kind: "tags" };
    }
    if (item.type === "object") return { kind: "object_list", item };
    return { kind: "unsupported" };
  }
  if (type === "object" && isPlainObject(node.properties)) return { kind: "object", node };
  return { kind: "unsupported" };
}

export function properties(node: SchemaNode): [string, SchemaNode][] {
  const props = effectiveNode(node).properties;
  if (!isPlainObject(props)) return [];
  return Object.entries(props).filter((e): e is [string, SchemaNode] => isPlainObject(e[1]));
}

export function requiredKeys(node: SchemaNode): Set<string> {
  const req = effectiveNode(node).required;
  return new Set(Array.isArray(req) ? req.filter((r): r is string => typeof r === "string") : []);
}

const UNIT_SUFFIX: [RegExp, string][] = [
  [/_minutes$/, "min"],
  [/_g$/, "g"],
];

/**
 * Field name → label in the reader's words: "prep_time_minutes" → "Prep time (min)", "protein_g" →
 * "Protein (g)", "source_url" → "Source URL". A schema `title` wins.
 */
export function fieldLabel(name: string, node?: SchemaNode): string {
  if (node && typeof node.title === "string") return node.title;
  let base = name;
  let unit: string | undefined;
  for (const [re, u] of UNIT_SUFFIX) {
    if (re.test(base)) {
      base = base.replace(re, "");
      unit = u;
      break;
    }
  }
  const text = base
    .replaceAll("_", " ")
    .replace(/\burl\b/g, "URL")
    // Compound nouns that take a hyphen ("follow_ups" → "Follow-ups", and so "Add follow-up").
    .replace(/\bfollow up(s?)\b/g, "follow-up$1");
  const label = text.charAt(0).toUpperCase() + text.slice(1);
  return unit ? `${label} (${unit})` : label;
}

/** Sentences that instruct the assistant rather than describe the field. */
const AGENT_DIRECTIVE =
  /\b(send the|send the full|omit|never|only set|only include|rather than guessing|arrays are replaced|used to detect|overwriting|to add one|convert|normalized unit|keep it concise|durable context|true once|true when)\b|\brequired:/i;

/**
 * Schema descriptions are written for assistants. For the edit form keep only the sentences that
 * describe the field, address the reader as "you", and print JSON example lists as plain lists.
 * Returns undefined when nothing useful is left.
 */
export function fieldHint(description: unknown): string | undefined {
  if (typeof description !== "string") return undefined;
  const sentences = description.match(/[^.!?]+(?:\.(?=\S)[^.!?]*)*[.!?]?(?:["”)]+)?\s*/g) ?? [description];
  const kept = sentences
    .map((x) => x.trim())
    .filter((x) => x !== "" && !AGENT_DIRECTIVE.test(x))
    .join(" ")
    .replace(/\[((?:"[^"\]]*"(?:,\s*)?)+)\]/g, (_m, list: string) => list.replaceAll('"', ""))
    .replace(/^Markdown:\s*/i, "")
    .replace(/\bthe user's\b/gi, (m) => (m.startsWith("T") ? "Your" : "your"))
    .replace(/\bthe user refers\b/g, "you refer")
    .replace(/\bthe user knows\b/g, "you know")
    .replace(/\bthe user met\b/g, "you met")
    .replace(/\bthe user\b/gi, (m) => (m.startsWith("T") ? "You" : "you"))
    .replace(/"([^"]*)"/g, "“$1”")
    .trim();
  if (kept === "") return undefined;
  return kept.charAt(0).toUpperCase() + kept.slice(1);
}

/**
 * Validation messages are written for assistants too ("Required field is missing (expected
 * array)."). In a form the reader only needs the first half. Display only.
 */
export function plainError(message: string): string {
  if (/^Required field is missing\b/.test(message)) return "This is required.";
  if (/^Too small: expected array to have >=1 items?\b/.test(message)) return "Add at least one.";
  return message.replace(/\s*\(expected [^)]*\)/g, "").replace(/\s*Did you send it as '[^']*'\?/g, "");
}

/** "Ingredients" → "ingredient", "Gift ideas" → "gift idea" (for "Add …" buttons). */
export function singularLabel(label: string): string {
  const lower = label.toLowerCase();
  return lower.endsWith("s") && !lower.endsWith("ss") ? lower.slice(0, -1) : lower;
}

/** Drop empty strings, undefined, NaN and empty objects (recursively) so optional fields stay absent. */
export function cleanValue(value: unknown): unknown {
  if (typeof value === "string") return value.trim() === "" ? undefined : value;
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (Array.isArray(value)) return value.map(cleanValue).filter((v) => v !== undefined);
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      const c = cleanValue(v);
      if (c !== undefined) out[k] = c;
    }
    return Object.keys(out).length === 0 ? undefined : out;
  }
  return value;
}

export function cleanRecord(values: Record<string, unknown>): Record<string, unknown> {
  const c = cleanValue(values);
  return isPlainObject(c) ? c : {};
}

function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => equal(v, b[i]));
  if (isPlainObject(a) && isPlainObject(b)) {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && equal(a[k], b[k]));
  }
  return false;
}

/**
 * RFC 7386 patch turning `baseline` into `next` at the top level: changed keys carry the new value
 * (objects/arrays whole), removed keys become null, unchanged keys are omitted.
 */
export function topLevelMergePatch(
  baseline: Record<string, unknown>,
  next: Record<string, unknown>,
): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(baseline), ...Object.keys(next)])) {
    const before = baseline[key];
    const after = next[key];
    if (after === undefined) {
      if (before !== undefined) patch[key] = null;
    } else if (!equal(before, after)) {
      patch[key] = after;
    }
  }
  return patch;
}

/**
 * Top-level field name → its label in the reader's words, schema `title`s included ("touchpoints" →
 * "Conversations"), for views that only hold field names (diffs, the activity feed).
 */
export function fieldLabels(schema: SchemaNode): Record<string, string> {
  return Object.fromEntries(properties(schema).map(([name, node]) => [name, fieldLabel(name, node)]));
}

/**
 * "/ingredients/2/quantity" → "Ingredients › 3 › Quantity" (array indexes shown 1-based). `labels`
 * (from `fieldLabels`) names the top-level field the way the pack titles it.
 */
export function pointerLabel(pointer: string, labels?: Record<string, string>): string {
  if (pointer === "") return "Record";
  return pointer
    .split("/")
    .slice(1)
    .map((seg) => seg.replaceAll("~1", "/").replaceAll("~0", "~"))
    .map((seg, i) =>
      /^\d+$/.test(seg)
        ? String(Number(seg) + 1)
        : ((i === 0 ? labels?.[seg] : undefined) ?? fieldLabel(seg)),
    )
    .join(" › ");
}

export function joinPointer(base: string, key: string | number): string {
  return `${base}/${String(key).replaceAll("~", "~0").replaceAll("/", "~1")}`;
}

/** Lines of pasted text as list items: trimmed, blank lines dropped, leading "1." / "2)" / "-" removed. */
export function splitPastedLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) =>
      line
        .trim()
        .replace(/^(?:\d{1,3}[.)]|[-*•])\s+/, "")
        .trim(),
    )
    .filter((line) => line !== "");
}
