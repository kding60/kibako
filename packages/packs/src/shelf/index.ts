import { definePack } from "@core/domain";
import { shelfSchema } from "./schema.ts";
import { shelfSkill } from "./skill.ts";
import { shelfView } from "./view.ts";

export const shelfPack = definePack({
  type: "shelf",
  version: 2,
  // 2 (2026-12-11): `related` (links between records), optional: stored data needs no change.
  migrations: { 1: (data) => data },
  displayName: "Shelf",
  description:
    "Books, films, TV shows and games: what the user thought of them, a rating, lines worth keeping, and ones people recommended. Not articles or essays (use articles).",
  dashboardLead: "Books, films, shows and games: what you thought of them, and what people told you to try.",
  icon: "library",
  captureMode: "auto",
  schema: shelfSchema,
  identityFields: ["title", "kind"],
  titleField: "title",
  skill: shelfSkill,
  view: shelfView,
  keywordFields: ["tags"],
  // Link previews (spec 08): a preview card of its page. No photo field: text first (see view.ts).
  sourceLink: { field: "url" },
  // Covers (2026-12-11): a link to the catalogue's own image, books from Open Library and shows from
  // TVmaze. Films and games have no source whose terms allow it.
  coverLookup: {
    kindField: "kind",
    providers: { book: "openlibrary", show: "tvmaze" },
    titleField: "title",
    creatorField: "creator",
    yearField: "year",
    otherTitlesField: "other_titles",
  },
  fieldHints: {
    title: "The title as published.",
    kind: "A book, film, show or game.",
    creator: "Who made it, as credited.",
    year: "The year it came out. For a show, the year it first aired.",
    other_titles: "Other names it goes by, such as its original title.",
    status: "Where you are with it.",
    rating: "Out of five, if you like.",
    thoughts: "What you thought, in your own words. Markdown works.",
    quotes: "Lines worth keeping word for word, with a note on why if you like.",
    recommended_by: "Who suggested it.",
    with: "Who you shared it with.",
    series: "The series it belongs to, if any.",
    series_number: "Its place in the series, such as 2.",
    format: "Print, ebook or audiobook.",
    narrator: "Who read the audiobook.",
    translator: "Who translated the edition you read.",
    where_watched: "The cinema, a streaming service, a plane.",
    rewatches: "Each time you watched it again, and how it felt.",
    seasons: "What you thought of particular seasons.",
    platform: "What you played it on.",
    finished_on: "When you finished it.",
    tags: "Short words you'd search by, such as sci-fi or cosy. Press Enter after each one.",
    url: "A page about it.",
  },
});

export { type ShelfData, shelfKinds, shelfSchema, shelfStatuses } from "./schema.ts";
