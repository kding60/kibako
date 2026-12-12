import type { CardSpec, ViewConfig } from "@core/domain";

// Articles (2026-12-10): text first. Most saved pages have no useful image, and a tint or placeholder
// would only repeat the title, so there is no cover: the card answers "what is this" (headline,
// site and author, the gist in three lines) and "why it is here" (what you kept from it). The detail
// page reads top to bottom: the gist, the points you kept, the passages word for word, your notes.
const articleCard: CardSpec = {
  type: "card",
  header: {
    title: "data.title",
    // As written: a site is often a domain ("mcfunley.com"), and the author may be missing.
    subtitle: { fields: ["data.author", "data.site"], separator: " · ", capitalize: false },
  },
  body: [
    { type: "excerpt", field: "data.summary", lines: 3 },
    { type: "badge_list", field: "data.tags", max: 2 },
    {
      type: "signal",
      rules: [
        {
          when: "count_at_least",
          field: "data.key_points",
          min: 1,
          label: "{count} key points",
          label_one: "1 key point",
          icon: "list-todo",
          context: [
            {
              when: "count_at_least",
              field: "data.quotes",
              min: 1,
              label: "{count} quotes",
              label_one: "1 quote",
            },
            { when: "present", field: "data.notes", label: "your notes" },
          ],
        },
        {
          when: "count_at_least",
          field: "data.quotes",
          min: 1,
          label: "{count} quotes",
          label_one: "1 quote",
          icon: "message-square",
        },
        { when: "present", field: "data.notes", label: "Your notes", icon: "pencil" },
      ],
    },
  ],
};

export const articlesView: ViewConfig = {
  collection: {
    default_layout: "cards",
    // One tap to see only what is about health, or money. "Other" stays under All.
    filter: {
      field: "data.category",
      label: "Category",
      options: [
        { value: "technology", label: "Technology" },
        { value: "science", label: "Science" },
        { value: "health", label: "Health" },
        { value: "money", label: "Money" },
        { value: "work", label: "Work" },
        { value: "culture", label: "Culture" },
        { value: "politics", label: "Politics" },
        { value: "life", label: "Life" },
      ],
    },
    cards: articleCard,
    table: {
      columns: [
        { field: "data.title", label: "Title", sortable: true },
        { field: "data.site", label: "Site", sortable: true },
        { field: "data.author", label: "Author", sortable: true },
        { field: "data.category", label: "Category", renderer: "badge", sortable: true },
        { field: "data.published_date", label: "Published", renderer: "date", sortable: true },
        { field: "data.tags", label: "Tags", renderer: "badge" },
      ],
    },
    sort: { field: "updated_at", dir: "desc" },
  },
  detail: {
    header: {
      title: "data.title",
      subtitle: { fields: ["data.author", "data.site"], separator: " · ", capitalize: false },
      badges: ["data.tags"],
    },
    // What was gathered reads down the main column; beside it, what the person kept for
    // themselves (their notes, the lines worth quoting) and where it came from.
    layout: "two_column",
    main: [
      { type: "markdown", title: "In short", field: "data.summary" },
      { type: "list", title: "Key points", field: "data.key_points" },
    ],
    sidebar: [
      { type: "markdown", title: "Your notes", field: "data.notes", style: "note" },
      {
        type: "list",
        title: "Quotes",
        field: "data.quotes",
        label_key: "text",
        note_key: "note",
        style: "quote",
      },
      // Where it came from: the date, then the card (one heading over both, so the date never
      // reads as a stray fact after the card's refresh row).
      {
        type: "key_value",
        title: "Source",
        fields: [
          {
            field: "data.published_date",
            label: "Published",
            renderer: "date",
            format: { dateStyle: "long" },
          },
        ],
      },
      { type: "link_preview", field: "data.url" },
    ],
  },
  form: {
    noun: "article",
    sections: [
      {
        title: "The article",
        fields: ["data.title", "data.url", "data.site", "data.author", "data.category", "data.tags"],
        essential: true,
      },
      {
        title: "What to keep",
        description: "The gist, and the points worth remembering.",
        fields: ["data.summary", "data.key_points"],
        essential: true,
      },
      { title: "Quotes", fields: ["data.quotes"] },
      { title: "Your notes", fields: ["data.notes"] },
      { title: "Details", fields: ["data.published_date"], collapsed: true },
    ],
  },
};
