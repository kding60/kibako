import type { CoverCandidate, CoverQuery } from "./match.ts";

/**
 * Searches a provider's public catalogue (network adapter in @core/media). Resolves to the
 * candidates it read, possibly none; rejects on a network or parse failure. Never called inside a
 * tenant transaction.
 */
export interface CoverFinder {
  search(query: CoverQuery): Promise<CoverCandidate[]>;
}
