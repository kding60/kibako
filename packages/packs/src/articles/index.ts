import { definePack } from "@core/domain";
import { articlesSchema } from "./schema.ts";
import { articlesSkill } from "./skill.ts";
import { articlesView } from "./view.ts";

export const articlesPack = definePack({
  type: "articles",
  // v2 (2026-12-11): an optional `category`. Records from v1 have none, so they pass through as they are.
  version: 3,
  // 3 (2026-12-11): `related` (links between records), optional: stored data needs no change.
  migrations: { 1: (data) => data, 2: (data) => data },
  displayName: "Articles",
  description:
    "Articles the user read: a summary or the specific points they asked to keep, exact quotes, and their own notes.",
  dashboardLead:
    "What you want to remember from what you read: the gist, the points and the lines worth keeping.",
  icon: "book-open",
  captureMode: "auto",
  schema: articlesSchema,
  identityFields: ["title"],
  titleField: "title",
  skill: articlesSkill,
  view: articlesView,
  keywordFields: ["tags"],
  // Link previews (spec 08): the server reads the article's page for a preview card. No photo field:
  // articles are text first (see view.ts).
  sourceLink: { field: "url" },
  fieldHints: {
    title: "The headline as published.",
    url: "A link to the article.",
    site: "Where it was published, such as a magazine or blog.",
    author: "Who wrote it.",
    published_date: "When it came out.",
    category: "What it's mostly about. Your tags can be more specific.",
    tags: "Short topics such as design or sleep. Press Enter after each one.",
    summary: "The gist in a few sentences.",
    key_points: "One point per box: the ones you want to remember.",
    quotes: "Passages worth keeping word for word, with a note on why if you like.",
    notes: "Why you kept it, what you'll do with it, where you disagree. Markdown works.",
  },
});

export { type ArticleData, articleCategories, articlesSchema } from "./schema.ts";
