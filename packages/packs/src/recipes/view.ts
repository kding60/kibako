import type { CardSpec, CoverSpec, ViewConfig } from "@core/domain";

// The cover (recipe photos, 2026-12-07): the recipe's photo when it has one; otherwise its cuisine's
// tint with a line icon for the kind of dish. Rules run in order, the first match wins: specific
// dishes and tags first, then broad shapes ("curry", "stew" → a bowl), then the generic pot.
const recipeCover: CoverSpec = {
  field: "data.title",
  tint_field: "data.cuisine",
  label_field: "data.cuisine",
  photo_field: "data.photo",
  icon: {
    rules: [
      { field: "data.tags", any_of: ["noodles", "pasta", "ramen"], icon: "noodles" },
      {
        field: "data.title",
        any_of: ["noodles", "pad thai", "ramen", "udon", "soba", "pho", "spaghetti", "linguine", "lo mein"],
        icon: "noodles",
      },
      { field: "data.tags", any_of: ["salad"], icon: "salad" },
      { field: "data.title", any_of: ["salad", "slaw"], icon: "salad" },
      { field: "data.tags", any_of: ["baking", "dessert", "cake"], icon: "cake" },
      {
        field: "data.title",
        any_of: ["cake", "bread", "muffins", "brownies", "cookies", "tart", "pie", "scones"],
        icon: "cake",
      },
      {
        field: "data.title",
        any_of: ["taco", "tacos", "burrito", "wrap", "wraps", "quesadilla", "fajitas", "enchiladas"],
        icon: "wrap",
      },
      { field: "data.tags", any_of: ["fish", "seafood"], icon: "fish" },
      {
        field: "data.title",
        any_of: ["salmon", "fish", "cod", "tuna", "prawns", "shrimp", "mackerel", "haddock"],
        icon: "fish",
      },
      { field: "data.tags", any_of: ["eggs", "one-pan", "stir-fry"], icon: "pan" },
      {
        field: "data.title",
        any_of: ["shakshuka", "omelette", "frittata", "eggs", "fried", "stir fry", "pancakes", "hash"],
        icon: "pan",
      },
      {
        field: "data.title",
        any_of: [
          "curry",
          "dal",
          "masala",
          "stew",
          "soup",
          "chili",
          "risotto",
          "ragu",
          "oats",
          "porridge",
          "muesli",
          "congee",
          "tagine",
        ],
        icon: "bowl",
      },
    ],
    fallback: "dish",
  },
};

const recipeCard: CardSpec = {
  type: "card",
  cover: recipeCover,
  header: {
    title: "data.title",
    right: [
      {
        type: "button",
        icon: "bookmark",
        label: "Bookmark",
        action: { type: "patch_field", field: "data.bookmarked", toggle: true },
      },
    ],
  },
  body: [
    {
      type: "facts",
      items: [
        {
          label: "Total time",
          field: ["data.prep_time_minutes", "data.cook_time_minutes"],
          icon: "clock",
          renderer: "duration",
        },
        { label: "Calories per serving", field: "data.macros.calories", icon: "flame", unit: "kcal" },
        { label: "Rating", field: "data.rating", renderer: "rating", format: { max: 5 } },
      ],
    },
    { type: "badge_list", field: "data.tags", max: 3 },
    {
      type: "signal",
      rules: [
        { when: "created_within", days: 3, label: "Added {relative}", icon: "sparkles", tone: "accent" },
        {
          when: "at_least",
          field: "data.rating",
          value: 5,
          label: "One of your favourites",
          icon: "heart",
          tone: "accent",
        },
        { when: "present", field: "data.personal_tweaks", label: "Has your tweaks", icon: "pencil" },
        // Last resort (ingredients are required), so a card never ends in a blank body.
        {
          when: "count_at_least",
          field: "data.ingredients",
          min: 1,
          label: "{count} ingredients",
          label_one: "1 ingredient",
          icon: "utensils",
        },
      ],
    },
  ],
};

export const recipesView: ViewConfig = {
  collection: {
    default_layout: "cards",
    cards: recipeCard,
    table: {
      columns: [
        { field: "data.title", label: "Title", sortable: true },
        { field: "data.cuisine", label: "Cuisine", renderer: "badge", sortable: true },
        { field: "data.tags", label: "Tags", renderer: "badge" },
        { field: "data.prep_time_minutes", label: "Prep", renderer: "duration", sortable: true },
        { field: "data.cook_time_minutes", label: "Cook", renderer: "duration", sortable: true },
        { field: "data.rating", label: "Rating", renderer: "rating", format: { max: 5 }, sortable: true },
      ],
    },
    sort: { field: "updated_at", dir: "desc" },
  },
  detail: {
    header: { title: "data.title", subtitle: "data.cuisine", badges: ["data.tags"] },
    // Time, servings and the per-serving numbers as one compact band under the cover.
    strip: [
      {
        type: "stat_row",
        stats: [
          { label: "Prep", field: "data.prep_time_minutes", unit: "min" },
          { label: "Cook", field: "data.cook_time_minutes", unit: "min" },
          { label: "Serves", field: "data.servings" },
        ],
      },
      {
        type: "stat_row",
        title: "Per serving",
        stats: [
          { label: "Calories", field: "data.macros.calories", unit: "kcal" },
          { label: "Protein", field: "data.macros.protein_g", unit: "g" },
          { label: "Carbs", field: "data.macros.carbs_g", unit: "g" },
          { label: "Fat", field: "data.macros.fat_g", unit: "g" },
        ],
      },
    ],
    layout: "two_column",
    main: [
      { type: "numbered_steps", title: "Method", field: "data.instructions" },
      { type: "markdown", title: "Your tweaks", field: "data.personal_tweaks", style: "note" },
    ],
    // Ingredients lead and stay in view beside the method.
    sidebar_position: "start",
    sidebar: [
      {
        type: "checklist",
        title: "Ingredients",
        field: "data.ingredients",
        label_key: "item",
        scalable: true,
        quantity_key: "quantity",
        unit_key: "unit",
        servings_field: "data.servings",
      },
      {
        type: "key_value",
        fields: [{ field: "data.rating", label: "Rating", renderer: "rating", format: { max: 5 } }],
      },
      // Link previews (spec 08, 2026-12-08): the stored preview of the source page, or a plain link.
      { type: "link_preview", title: "Source", field: "data.source_url" },
    ],
    follow_along: { label: "Cooking mode" },
  },
  // ---- Record forms (forms redesign, 2026-12-07; spec 01 "form layout") ----
  // The "New" sheet shows the essential sections; the rest are named disclosures there. Required
  // fields (title, ingredients, instructions) must sit in essential sections (lint rule 7).
  form: {
    noun: "recipe",
    sections: [
      { title: "The dish", fields: ["data.title", "data.cuisine", "data.tags"], essential: true },
      // Uploads (spec 07, 2026-12-08): the dashboard's photo control; a disclosure in the "New" sheet.
      { title: "Photo", fields: ["data.photo"] },
      { title: "Ingredients", fields: ["data.ingredients"], essential: true },
      {
        title: "Method",
        description: "Pasting a list into an empty step makes one step per line.",
        fields: ["data.instructions"],
        essential: true,
      },
      {
        title: "Time and servings",
        fields: ["data.servings", "data.prep_time_minutes", "data.cook_time_minutes"],
      },
      { title: "Nutrition", fields: ["data.macros"], collapsed: true },
      {
        title: "Your notes",
        fields: ["data.personal_tweaks", "data.rating", "data.bookmarked", "data.source_url"],
      },
    ],
  },
};
