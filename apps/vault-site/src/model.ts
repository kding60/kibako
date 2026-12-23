// What a page of the site is drawn from. It is also sent to the browser as it stands, so nothing that
// isn't on the page may be in it.
import type { CardSpec, DetailSpec, JsonObject } from "@core/domain";

export interface SiteRecord {
  id: string;
  packType: string;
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
        cards: CardSpec | null;
        up: { name: string; href: string };
      }
  );
