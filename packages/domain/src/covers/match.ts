// Cover lookup (2026-12-11): which public catalogue to ask for a record's cover, and whether an
// answer is the same work. Pure: the network adapters return candidates, the rules live here. A cover
// is only ever a link to the provider's image (the person's browser loads it); nothing is stored but
// the reference.
import type { PackDefinition } from "../packs/types.ts";

export const coverProviders = ["openlibrary", "tvmaze"] as const;
export type CoverProvider = (typeof coverProviders)[number];

/** Who to credit, by provider. */
export const COVER_CREDIT: Readonly<Record<CoverProvider, string>> = {
  openlibrary: "Open Library",
  tvmaze: "TVmaze",
};

/** What is looked up: the record's title, and its creator and year when it has them. */
export interface CoverQuery {
  provider: CoverProvider;
  title: string;
  /** The record's other names for the work (an original-language title): any may match. */
  otherTitles?: string[];
  creator?: string;
  year?: number;
}

/** One search result, as the adapter read it. Image URLs are https on the provider's image host. */
export interface CoverCandidate {
  title: string;
  year?: number;
  creators?: string[];
  imageUrl: string;
  largeImageUrl?: string;
  /** The work's page on the provider (the credit link). */
  sourceUrl: string;
}

/** Lowercase, accents and punctuation removed, "the"/"a"/"an" dropped at the start, single spaces. */
export function normalizeTitle(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w !== "")
    .join(" ")
    .replace(/^(the|a|an) /, "");
}

/**
 * The same person: the candidate credit holds the creator's last name and, when the creator has more
 * than one word, their first name or its initial ("Frank Herbert" ≠ "Brian Herbert"; "Liu Cixin" =
 * "Cixin Liu"; "Clarke" = "Susanna Clarke").
 */
function sameCreator(creator: string, credits: readonly string[]): boolean {
  const wanted = normalizeTitle(creator)
    .split(" ")
    .filter((w) => w !== "");
  const last = wanted.at(-1);
  const first = wanted[0];
  if (!last || !first) return false;
  return credits.some((credit) => {
    const tokens = normalizeTitle(credit).split(" ");
    if (!tokens.includes(last)) return false;
    if (wanted.length === 1) return true;
    // "F. Herbert" = "Frank Herbert" = "Herbert, F.": a full first name, or an initial on either side.
    return tokens.some(
      (t) =>
        t !== last &&
        (t === first || (t.length === 1 && t === first[0]) || (first.length === 1 && t[0] === first)),
    );
  });
}

/**
 * The candidate that is the same work, or undefined. Strict on purpose: a wrong cover is worse than
 * none. The title must match exactly (normalised; the record's other titles count too). A year, when
 * both sides have one, must be within one; a creator, when both sides have one, the same person. Among
 * those, a candidate whose year or creator was actually confirmed wins; when several are equally
 * (un)confirmed and there is more than one, nothing is picked unless something was confirmed (several
 * confirmed ones are the same work listed twice, e.g. editions).
 */
export function pickCover(
  query: CoverQuery,
  candidates: readonly CoverCandidate[],
): CoverCandidate | undefined {
  const titles = new Set(
    [query.title, ...(query.otherTitles ?? [])].map(normalizeTitle).filter((t) => t !== ""),
  );
  if (titles.size === 0) return undefined;
  const scored = candidates.flatMap((c) => {
    if (!titles.has(normalizeTitle(c.title))) return [];
    const yearKnown = query.year !== undefined && c.year !== undefined;
    if (yearKnown && Math.abs((c.year as number) - (query.year as number)) > 1) return [];
    const creatorKnown = !!query.creator && !!c.creators?.length;
    if (creatorKnown && !sameCreator(query.creator as string, c.creators as string[])) return [];
    return [{ c, score: (yearKnown ? 1 : 0) + (creatorKnown ? 1 : 0) }];
  });
  if (scored.length === 0) return undefined;
  const best = Math.max(...scored.map((s) => s.score));
  if (scored.length === 1) return scored[0]?.c;
  return best > 0 ? scored.find((s) => s.score === best)?.c : undefined;
}

const stringList = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim())
    : [];

/** The query for a record of a pack that looks up covers, or undefined (no lookup for its kind / no title). */
export function coverQueryOf(pack: PackDefinition, data: Record<string, unknown>): CoverQuery | undefined {
  const spec = pack.coverLookup;
  if (!spec) return undefined;
  const kind = data[spec.kindField];
  const provider =
    typeof kind === "string" && Object.hasOwn(spec.providers, kind) ? spec.providers[kind] : undefined;
  const title = data[spec.titleField];
  if (!provider || typeof title !== "string" || title.trim() === "") return undefined;
  const creator = spec.creatorField ? data[spec.creatorField] : undefined;
  const year = spec.yearField ? data[spec.yearField] : undefined;
  const yearNumber = typeof year === "string" && /^\d{4}$/.test(year) ? Number(year) : undefined;
  const otherTitles = spec.otherTitlesField ? stringList(data[spec.otherTitlesField]) : [];
  return {
    provider,
    title: title.trim(),
    ...(otherTitles.length > 0 ? { otherTitles } : {}),
    ...(typeof creator === "string" && creator.trim() !== "" ? { creator: creator.trim() } : {}),
    ...(yearNumber !== undefined ? { year: yearNumber } : {}),
  };
}

/** Providers whose search results carry credits: only for them does the creator change a lookup. */
const CREDITED: ReadonlySet<CoverProvider> = new Set(["openlibrary"]);

/** What a lookup was for: a new title (or other title), year, kind, or a creator the provider can check, looks again. */
export function coverLookupKey(query: CoverQuery): string {
  return [
    query.provider,
    normalizeTitle(query.title),
    [...new Set((query.otherTitles ?? []).map(normalizeTitle))].sort().join("/"),
    CREDITED.has(query.provider) && query.creator ? normalizeTitle(query.creator) : "",
    query.year ?? "",
  ]
    .join("|")
    .slice(0, 600);
}
