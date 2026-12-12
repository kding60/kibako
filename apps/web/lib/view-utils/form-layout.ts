// Pack form layout (ViewConfig `form`, spec 01) → the sections a record form renders. Pure, no React.
import { type FormSpec, RELATED_FIELD } from "@core/domain";
import { effectiveNode, properties, requiredKeys, type SchemaNode } from "./schema-form";

export interface FormSectionModel {
  /** Stable, URL-safe id from the title ("How to reach them" → "how-to-reach-them"). */
  id: string;
  title: string;
  description?: string;
  /** Top-level keys, in order. */
  fields: string[];
  /** Shown in the quick "New" form; the others are disclosures there. */
  essential: boolean;
  /** Folded in the edit form while it holds nothing. */
  collapsed: boolean;
  /** Shown only while top-level `field` holds one of `in` (or while the section holds something). */
  when?: { field: string; in: string[] };
  /** Words for this section's fields by another field's value (the form's `variants`). */
  variants?: FormVariantsModel;
}

/** By `field`'s value: labels for top-level keys, and option labels per enum key. */
export interface FormVariantsModel {
  field: string;
  values: Record<
    string,
    { labels?: Record<string, string>; options?: Record<string, Record<string, string>> }
  >;
}

function withVariants(form: FormSpec, fields: readonly string[]): { variants?: FormVariantsModel } {
  const variants = variantsFor(form, fields);
  return variants ? { variants } : {};
}

const key = (ref: string) => ref.slice("data.".length);

/** The form's variants narrowed to some fields, keyed by top-level key; undefined when none apply. */
function variantsFor(form: FormSpec, fields: readonly string[]): FormVariantsModel | undefined {
  if (!form.variants) return undefined;
  const values: FormVariantsModel["values"] = {};
  for (const [value, v] of Object.entries(form.variants.values)) {
    const pick = <T>(m: Record<string, T> | undefined) =>
      Object.fromEntries(
        Object.entries(m ?? {}).flatMap(([ref, x]) => (fields.includes(key(ref)) ? [[key(ref), x]] : [])),
      );
    const labels = pick(v.labels);
    const options = pick(v.options);
    if (Object.keys(labels).length + Object.keys(options).length === 0) continue;
    values[value] = { labels, options };
  }
  return Object.keys(values).length === 0 ? undefined : { field: key(form.variants.field), values };
}

export const OTHER_SECTION_ID = "other-details";

export function sectionId(title: string): string {
  const slug = title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return slug === "" ? "section" : slug;
}

/**
 * Sections for a schema. Keys the layout names but the schema lacks are skipped (a stale user
 * override must not break the form); keys the layout does not name go to "Other details" at the end,
 * except the layout's `hidden` ones.
 * Without a layout: one untitled-looking section holding every field, all essential.
 */
export function resolveFormSections(schema: SchemaNode, form: FormSpec | undefined): FormSectionModel[] {
  // Links between records are managed on the record page, never in the form (its value is kept on save
  // like any field the form does not show).
  const keys = properties(schema)
    .map(([k]) => k)
    .filter((k) => k !== RELATED_FIELD);
  if (!form) {
    return [{ id: "fields", title: "", fields: keys, essential: true, collapsed: false }];
  }
  // Hidden fields (e.g. a photo path, which has no control yet) are never shown, but a required one
  // is: an override must not make the form impossible to submit. Their stored values are kept on save
  // because the form submits every value it was given.
  const required = requiredKeys(effectiveNode(schema));
  const placed = new Set<string>(
    (form.hidden ?? []).map((ref) => ref.slice("data.".length)).filter((k) => !required.has(k)),
  );
  const sections: FormSectionModel[] = [];
  for (const s of form.sections) {
    const fields = s.fields
      .map((ref) => ref.slice("data.".length))
      .filter((k) => keys.includes(k) && !placed.has(k));
    for (const k of fields) placed.add(k);
    if (fields.length === 0) continue;
    sections.push({
      id: sectionId(s.title),
      title: s.title,
      description: s.description,
      fields,
      essential: s.essential === true,
      collapsed: s.collapsed === true,
      // A section that holds a required field is always shown: a `when` (from an override) must not
      // make the form impossible to submit.
      ...(s.when && !fields.some((f) => required.has(f))
        ? { when: { field: key(s.when.field), in: s.when.in } }
        : {}),
      ...withVariants(form, fields),
    });
  }
  const rest = keys.filter((k) => !placed.has(k));
  if (rest.length > 0) {
    sections.push({
      id: OTHER_SECTION_ID,
      title: "Other details",
      fields: rest,
      essential: false,
      collapsed: false,
      ...withVariants(form, rest),
    });
  }
  // A required field outside the essentials (possible only through a user override) is never hidden
  // behind a disclosure in the quick form: its section becomes essential.
  const anyEssential = sections.some((s) => s.essential);
  return sections.map((s) => ({
    ...s,
    essential: !anyEssential || s.essential || s.fields.some((f) => required.has(f)),
  }));
}

/** The section holding a top-level key, if any. */
export function sectionOf(sections: readonly FormSectionModel[], key: string): FormSectionModel | undefined {
  return sections.find((s) => s.fields.includes(key));
}

/** True when a value holds something a person entered (empty strings, lists and objects do not count). */
export function hasContent(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim() !== "";
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.some(hasContent);
  if (typeof value === "object") return Object.values(value).some(hasContent);
  return false;
}

/**
 * A value with everything empty removed (blank strings, `false`, empty rows, lists and objects), for
 * telling whether a form holds unsaved work. An untouched blank row is not work worth guarding.
 */
export function pruneEmpty(value: unknown): unknown {
  if (Array.isArray(value)) {
    const items = value.map(pruneEmpty).filter((v) => v !== undefined);
    return items.length === 0 ? undefined : items;
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      const p = pruneEmpty(v);
      if (p !== undefined) out[k] = p;
    }
    return Object.keys(out).length === 0 ? undefined : out;
  }
  return hasContent(value) ? value : undefined;
}

/**
 * Link into the edit form for one list ("data.touchpoints"): only the section that holds it, with a
 * new row added. Without a section for it, the whole form.
 */
export function editListHref(recordId: string, field: string, sections: readonly FormSectionModel[]): string {
  const key = field.split(".").slice(1).join(".");
  const section = sectionOf(sections, key);
  const query = new URLSearchParams();
  if (section && section.id !== "fields") query.set("section", section.id);
  query.set("add", `/${key}`);
  return `/records/${recordId}/edit?${query.toString()}`;
}
