// What a section of the type loses when the person gives it another heading.
import type { SectionDef, VaultType } from "@core/vault";

/**
 * What to tell the person after they wrote in a section; null when it still does what it did. `was` and `is`: the
 * field that showed it before and after; `source`: the note's words now.
 */
export function headingGone(
  { sections }: VaultType,
  was: string,
  is: string,
  source: Readonly<Record<string, string>>,
): string | null {
  // A list that could not be read has its words in a field of their own.
  const fieldsOf = ({ key }: SectionDef) => [`data.${key}`, `data.${key}_text`];
  const at = (field: string) => sections.find((s) => fieldsOf(s).includes(field));
  const section = at(was);
  // Taken out altogether, or still there under one of their own that was put above it.
  if (!section || !source[is] || fieldsOf(section).some((field) => source[field])) return null;
  const now = at(is);
  const reminds = (s?: SectionDef) => s?.type === "tasks" && s.remind === true;
  const back = "Give it that heading again to undo this.";
  if (reminds(section) && !reminds(now))
    return `“${section.heading}” is not called that any more, so its dates no longer remind you. ${back}`;
  return now
    ? null
    : `“${section.heading}” is not called that any more, so it is a section of your own now. ${back}`;
}
