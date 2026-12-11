// MCP Apps preview card (spec 04 §4): the plain-JSON view model a tool result carries in
// `_meta["kibako/card"]` for the `ui://kibako/record-card` app. Pure: the pack's
// card spec (preview, else collection.cards) is evaluated HERE, server-side, with the same
// formatters the dashboard uses; the card shell only places these strings with textContent.
import { type CardSpec, getField, type ViewElement } from "@core/domain";
import { factValue, subtitleText } from "../view-utils/card.ts";
import { formatDateValue } from "../view-utils/dates.ts";
import {
  formatCurrency,
  formatDuration,
  formatNumber,
  humanize,
  scalarText,
  toFiniteNumber,
  toStringList,
} from "../view-utils/format.ts";
import { safeHref } from "../view-utils/links.ts";

/** `_meta` key of the card model on get_record / upsert_record results (UI-only; not for the model). */
export const CARD_META_KEY = "kibako/card";

export interface CardFact {
  label?: string;
  text: string;
  /** Only ever an http(s)/mailto URL that passed `safeHref`. */
  href?: string;
}

export interface CardModel {
  v: 1;
  pack_type: string;
  pack_name: string;
  record_id: string;
  title: string;
  subtitle?: string;
  /** "pending": the card shows a staged change waiting in the Pending Inbox. */
  status: "active" | "archived" | "pending";
  operation?: "create" | "update" | "archive";
  badges: string[];
  facts: CardFact[];
  changed_fields: string[];
  /** Dashboard deep link: the record page, or the Inbox anchor of the pending change. */
  url?: string;
  pending_change_id?: string;
  /** Other changes of this (active) record still waiting in the Inbox. */
  pending_count: number;
  suggestions_url?: string;
  /**
   * True only when `resolve_pending` is available for this request: the user opted in to in-chat
   * approvals AND the client declared MCP Apps support (the same gate as the tool itself).
   */
  can_resolve: boolean;
}

export interface CardInput {
  packType: string;
  packName: string;
  recordId: string;
  status: CardModel["status"];
  operation?: CardModel["operation"];
  /** Record data to show (for a pending change: the proposed data, else the current data). */
  data: Record<string, unknown> | null;
  fallbackTitle?: string;
  card: CardSpec | undefined;
  changedFields?: string[];
  url?: string;
  pendingChangeId?: string;
  pendingCount?: number;
  appUrl: string;
  canResolve: boolean;
  now?: Date;
}

const MAX_BADGES = 8;
const MAX_FACTS = 8;
const MAX_TEXT = 200;

function clip(text: string, max = MAX_TEXT): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function baseUrl(appUrl: string): string {
  return appUrl.replace(/\/+$/, "");
}

/** The pack's card for the preview: `preview`, else the collection's card layout. */
export function previewCardSpec(view: {
  preview?: CardSpec;
  collection: { cards?: CardSpec; board?: { card: CardSpec } };
}): CardSpec | undefined {
  return view.preview ?? view.collection.cards ?? view.collection.board?.card;
}

/** Display text of one value for a renderer (mirrors components/views/fields, as plain text). */
function valueText(
  value: unknown,
  renderer: string | undefined,
  display: { unit?: string; format?: { currency?: string; dateStyle?: string; max?: number } } | undefined,
  now: Date,
): CardFact | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  switch (renderer) {
    case "date": {
      const style = display?.format?.dateStyle as "short" | "medium" | "long" | "relative" | undefined;
      const d = formatDateValue(value, style ?? "medium", now);
      const text = d?.text ?? scalarText(value);
      return text ? { text } : undefined;
    }
    case "currency": {
      const n = toFiniteNumber(value);
      return n === undefined ? undefined : { text: formatCurrency(n, display?.format?.currency) };
    }
    case "duration": {
      const n = toFiniteNumber(value);
      return n === undefined ? undefined : { text: formatDuration(n) };
    }
    case "rating": {
      const n = toFiniteNumber(value);
      if (n === undefined) return undefined;
      const max = Math.min(display?.format?.max ?? 5, 10);
      const filled = Math.max(0, Math.min(max, Math.round(n)));
      return { text: `${"★".repeat(filled)}${"☆".repeat(max - filled)}` };
    }
    case "link": {
      const href = safeHref(value);
      const text = scalarText(value);
      if (!text) return undefined;
      return href ? { text, href } : { text };
    }
    case "badge":
      return toStringList(value).length > 0
        ? { text: toStringList(value).map(humanize).join(", ") }
        : undefined;
    default: {
      const n = typeof value === "number" ? toFiniteNumber(value) : undefined;
      if (n !== undefined) return { text: `${formatNumber(n)}${display?.unit ? ` ${display.unit}` : ""}` };
      const text = scalarText(value);
      return text ? { text } : undefined;
    }
  }
}

function collect(
  elements: ViewElement[] | undefined,
  data: Record<string, unknown>,
  now: Date,
  out: { badges: string[]; facts: CardFact[] },
): void {
  for (const el of elements ?? []) {
    switch (el.type) {
      case "badge_list":
        out.badges.push(
          ...toStringList(getField(data, el.field))
            .slice(0, el.max ?? MAX_BADGES)
            .map(humanize),
        );
        break;
      case "metric_row":
        for (const m of el.metrics) {
          const v = getField(data, m.field);
          const n = toFiniteNumber(v);
          const fact =
            m.renderer && m.renderer !== "number"
              ? valueText(v, m.renderer, { unit: m.unit }, now)
              : n !== undefined
                ? { text: `${formatNumber(n)}${m.unit ? ` ${m.unit}` : ""}` }
                : undefined;
          if (fact) out.facts.push({ label: m.label, ...fact });
        }
        break;
      case "field": {
        const d = el.display;
        const fact = valueText(getField(data, d.field), d.renderer, d, now);
        if (fact) out.facts.push(d.label ? { label: d.label, ...fact } : fact);
        break;
      }
      case "facts":
        for (const item of el.items) {
          const v = factValue(data, item.field);
          const n = item.renderer === undefined ? toFiniteNumber(v) : undefined;
          const fact =
            n !== undefined
              ? { text: `${formatNumber(n)}${item.unit ? ` ${item.unit}` : ""}` }
              : typeof v === "string" && item.renderer === undefined
                ? { text: humanizeText(v) ?? v }
                : valueText(v, item.renderer, item, now);
          if (fact) out.facts.push({ label: item.label, ...fact });
        }
        break;
      // Avatars, covers and signals are dashboard visuals; buttons (bookmark toggles, open_detail …)
      // are dashboard interactions: neither is in the chat card.
      default:
        break;
    }
  }
}

/** "close_friend" → "Close friend" (the dashboard does the same with CSS first-letter). */
function humanizeText(value: string | undefined): string | undefined {
  if (!value) return value;
  const h = humanize(value);
  return h.charAt(0).toLocaleUpperCase("en-US") + h.slice(1);
}

/** Builds the card model. All strings are plain text; links are pre-filtered by `safeHref`. */
export function buildCardModel(input: CardInput): CardModel {
  const now = input.now ?? new Date();
  const data = input.data ?? {};
  const spec = input.card;
  const out = { badges: [] as string[], facts: [] as CardFact[] };
  let title = input.fallbackTitle;
  let subtitle: string | undefined;
  if (spec) {
    title = scalarText(getField(data, spec.header.title)) ?? title;
    // A cover's label (e.g. cuisine) stands in for the subtitle: the chat card has no cover.
    subtitle =
      subtitleText(data, spec.header.subtitle) ??
      (spec.cover?.label_field
        ? humanizeText(scalarText(getField(data, spec.cover.label_field)))
        : undefined);
    collect(spec.header.left, data, now, out);
    collect(spec.header.right, data, now, out);
    collect(spec.body, data, now, out);
    collect(spec.footer?.left, data, now, out);
    collect(spec.footer?.right, data, now, out);
  }
  const base = baseUrl(input.appUrl);
  const url =
    safeHref(input.url) ??
    safeHref(
      input.status === "pending" && input.pendingChangeId
        ? `${base}/suggestions#${encodeURIComponent(input.pendingChangeId)}`
        : `${base}/records/${encodeURIComponent(input.recordId)}`,
    );
  const pending = input.status === "pending";
  return {
    v: 1,
    pack_type: input.packType,
    pack_name: clip(input.packName, 80),
    record_id: input.recordId,
    title: clip(title ?? "Untitled"),
    ...(subtitle ? { subtitle: clip(subtitle) } : {}),
    status: input.status,
    ...(input.operation ? { operation: input.operation } : {}),
    badges: [...new Set(out.badges.map((b) => clip(b, 40)))].slice(0, MAX_BADGES),
    facts: out.facts.slice(0, MAX_FACTS).map((f) => ({ ...f, text: clip(f.text) })),
    changed_fields: (input.changedFields ?? []).slice(0, 20),
    ...(url ? { url } : {}),
    ...(pending && input.pendingChangeId ? { pending_change_id: input.pendingChangeId } : {}),
    pending_count: input.pendingCount ?? 0,
    ...(safeHref(`${base}/suggestions`) ? { suggestions_url: safeHref(`${base}/suggestions`) } : {}),
    // Never offer Approve/Reject for a saved record: only for a pending change with an id.
    can_resolve: pending && input.pendingChangeId !== undefined && input.canResolve,
  };
}
