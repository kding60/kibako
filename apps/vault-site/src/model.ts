// What a page of the site is drawn from. It is also sent to the browser as it stands, so nothing that
// isn't on the page may be in it.
import type { CardSpec, DetailSpec, JsonObject } from "@core/domain";

/** Widths a photo is copied in, as `media/<id>-<size>.webp`. */
export const PHOTO_SIZES = { s: 480, m: 1200, l: 1600 } as const;

export interface SiteRecord {
  id: string;
  type: string;
  title: string;
  data: JsonObject;
}

export interface SiteCollection {
  name: string;
  href: string;
  cards: CardSpec;
  records: SiteRecord[];
  /** How many there are when `records` holds only the first ones. */
  total: number;
}

export interface SiteFrame {
  title: string;
  /** Where the site lives on its host, with slashes at both ends. */
  base: string;
  menu: { name: string; href: string }[];
  /** ISO time of the build: "today" until the page is live in a browser. */
  built: string;
}

export type SitePage = SiteFrame &
  (
    | { kind: "home"; intro: string; collections: SiteCollection[] }
    | { kind: "collection"; collection: SiteCollection }
    | {
        kind: "note";
        record: SiteRecord;
        detail: DetailSpec;
        cards: CardSpec;
        up: { name: string; href: string };
      }
  );
