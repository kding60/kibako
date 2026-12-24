import { parseDocument } from "yaml";

/** A note's properties as plain values; {} when there are none, null when the yaml is broken. */
export function readProperties(yaml: string | null): Record<string, unknown> | null {
  if (yaml === null || yaml.trim() === "") return {};
  const doc = parseDocument(yaml);
  if (doc.errors.length > 0) return null;
  const value: unknown = doc.toJS();
  if (value === null) return {};
  return typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}
