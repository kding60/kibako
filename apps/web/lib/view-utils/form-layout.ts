// Pack form layout (ViewConfig `form`, spec 01) → the sections a record form renders. Pure, no React.
import type { FormSpec } from "@core/domain";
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
  const keys = properties(schema).map(([k]) => k);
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
