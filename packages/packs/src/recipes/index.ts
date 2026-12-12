import { definePack } from "@core/domain";
import { recipesSchema } from "./schema.ts";
import { recipesSkill } from "./skill.ts";
import { recipesView } from "./view.ts";

export const recipesPack = definePack({
  type: "recipes",
  version: 2,
  // 2 (2026-12-11): `related` (links between records), optional: stored data needs no change.
  migrations: { 1: (data) => data },
  displayName: "Recipes",
  description: "The user's cookbook: structured, scalable recipes with personal tweaks and ratings.",
  dashboardLead: "Dishes you cook or want to try, with your own tweaks and ratings.",
  icon: "chef-hat",
  captureMode: "suggest",
  schema: recipesSchema,
  identityFields: ["title"],
  titleField: "title",
  skill: recipesSkill,
  view: recipesView,
  keywordFields: ["cuisine", "tags"],
  // Link previews (spec 08): the server reads the source page and may add its photo when none is set.
  sourceLink: { field: "source_url", photoField: "photo" },
  fieldHints: {
    title: "What you call this dish.",
    cuisine: "The kitchen it comes from, such as Thai or Italian.",
    tags: "Short labels such as vegetarian or weeknight. Press Enter after each one.",
    servings: "How many the quantities below serve.",
    prep_time_minutes: "Hands-on time.",
    cook_time_minutes: "Time on the heat or in the oven.",
    macros: "Per serving. Leave blank what you don’t know.",
    ingredients: "In the order they are used. Leave the quantity empty for “to taste”.",
    instructions: "One step per box, in order.",
    personal_tweaks: "Your own changes and lessons. Markdown works.",
    source_url: "A link to where it came from.",
    rating: "From 1 to 5.",
  },
});

export { type RecipeData, recipesSchema } from "./schema.ts";
