/**
 * Link previews for the demo (spec 08 §8): a LinkFetcher that serves bundled HTML fixtures, so
 * seeding never touches the network. The fixtures' text was written for this project, not copied from
 * the sites. Images are never served: every seeded recipe with a link already has its own photo, and
 * the article pages declare none.
 */
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FetchedImage, FetchedPage, FetchResult, LinkFetcher } from "@core/domain";

export const SEED_LINK_PAGE_DIR = join(dirname(fileURLToPath(import.meta.url)), "link-pages");

/** Normalised source URL → fixture file. */
export const SEED_LINK_PAGES: Readonly<Record<string, string>> = {
  "https://www.seriouseats.com/weeknight-pad-thai-recipe": "pad-thai.html",
  "https://www.bonappetit.com/recipe/crispy-pork-carnitas-tacos": "carnitas.html",
  "https://www.maangchi.com/recipe/kimchi-bokkeumbap": "kimchi-fried-rice.html",
  "https://cooking.nytimes.com/recipes/1014721-shakshuka-with-feta": "shakshuka.html",
  "https://waitbutwhy.com/2015/12/the-tail-end.html": "tail-end.html",
  "https://www.orwellfoundation.com/the-orwell-foundation/orwell/essays-and-other-works/politics-and-the-english-language/":
    "politics-english.html",
  "https://kk.org/thetechnium/1000-true-fans/": "true-fans.html",
  "https://collabfund.com/blog/the-psychology-of-money/": "psychology-money.html",
  "https://www.newyorker.com/magazine/2007/12/10/the-checklist": "checklist.html",
  "https://michaelpollan.com/articles-archive/unhappy-meals/": "unhappy-meals.html",
};

export class FixtureLinkFetcher implements LinkFetcher {
  constructor(private readonly pages: Readonly<Record<string, string>> = SEED_LINK_PAGES) {}

  async fetchPage(url: string): Promise<FetchResult<FetchedPage>> {
    const file = Object.hasOwn(this.pages, url) ? this.pages[url] : undefined;
    if (!file) return { ok: false, failure: { code: "network" } };
    return {
      ok: true,
      value: { finalUrl: url, html: await readFile(join(SEED_LINK_PAGE_DIR, file), "utf8") },
    };
  }

  async fetchImage(): Promise<FetchResult<FetchedImage>> {
    return { ok: false, failure: { code: "disabled" } };
  }
}
