// Pure formatting helpers shared by field renderers and blocks. No React, no DOM.

/** "in_person" → "in person". Display only; never used to write data. */
export function humanize(value: string): string {
  return value.replaceAll("_", " ");
}

/** "thai" → "Thai", "middle eastern" → "Middle eastern": what `first-letter:uppercase` shows, as a value. */
export function capitalizeFirst(value: string): string {
  return value.charAt(0).toLocaleUpperCase("en-US") + value.slice(1);
}

/**
 * Pack descriptions are written for assistants ("People the user knows…"). On the dashboard the
 * reader is the user, so "the user" reads as "you". Display only.
 */
export function userFacingDescription(text: string): string {
  return text
    .replace(
      /\b(the user|The user) (has|is|does|(\w+?)s)\b/g,
      (_m, who: string, verb: string, stem?: string) => {
        const you = who === "The user" ? "You" : "you";
        const plain =
          verb === "has" ? "have" : verb === "is" ? "are" : verb === "does" ? "do" : (stem ?? verb);
        return `${you} ${plain}`;
      },
    )
    .replace(/\bThe user's\b/g, "Your")
    .replace(/\bthe user's\b/g, "your")
    .replace(/\bThe user\b/g, "You")
    .replace(/\bthe user\b/g, "you");
}

export function isPresent(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim() !== "";
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

/** Strings (or a single string) from a value; other item types are dropped. */
export function toStringList(value: unknown): string[] {
  if (typeof value === "string") return value.trim() === "" ? [] : [value];
  if (typeof value === "number" || typeof value === "boolean") return [String(value)];
  if (!Array.isArray(value)) return [];
  return value.flatMap((v) =>
    typeof v === "string" ? (v.trim() === "" ? [] : [v]) : typeof v === "number" ? [String(v)] : [],
  );
}

export function toFiniteNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

export function formatNumber(value: number, maxFractionDigits = 2): string {
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: maxFractionDigits }).format(value);
}

/** Minutes → "25 min", "1 h 30 min", "4 h" (rounded to whole minutes). */
export function formatDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  if (total < 60) return `${total} min`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

export function formatCurrency(value: number, currency = "USD"): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(value);
  } catch {
    return `${formatNumber(value)} ${currency}`;
  }
}

/** Compact scalar text for unknown values (objects render nothing). */
export function scalarText(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() === "" ? undefined : value;
  if (typeof value === "number") return Number.isFinite(value) ? formatNumber(value) : undefined;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) {
    const list = toStringList(value);
    return list.length > 0 ? list.join(", ") : undefined;
  }
  return undefined;
}

/**
 * The lead under a pack's page title: the pack's own words for people (`dashboardLead`) when it has
 * them, otherwise its assistant-facing description reworded for the reader.
 */
export function packLead(pack: { description: string; dashboardLead?: string }): string {
  return pack.dashboardLead ?? userFacingDescription(pack.description);
}
