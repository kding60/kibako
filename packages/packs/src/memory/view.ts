import type { CardSpec, ViewConfig } from "@core/domain";

// Memory (2026-12-21): what the person's assistants know about them, in one place they control. The
// pinned ones ("Always know") lead, because those are what every connected assistant is told at the
// start of a conversation; the pin on each card moves it in or out. Nothing here nags or goes stale
// on its own: no ages, no "still true?".
const memoryCard: CardSpec = {
  type: "card",
  header: {
    title: "data.statement",
    subtitle: "data.kind",
    right: [
      {
        type: "button",
        icon: "pin",
        label: "Always know",
        action: { type: "patch_field", field: "data.always_know", toggle: true },
      },
    ],
  },
  body: [
    { type: "excerpt", field: "data.details", lines: 2 },
    { type: "connections", max: 3 },
    { type: "badge_list", field: "data.tags", max: 3 },
  ],
};

export const memoryView: ViewConfig = {
  collection: {
    default_layout: "cards",
    filter: {
      field: "data.kind",
      label: "Kind",
      options: [
        { value: "fact", label: "Facts" },
        { value: "preference", label: "Preferences" },
        { value: "project", label: "Projects" },
        { value: "decision", label: "Decisions" },
      ],
    },
    cards: memoryCard,
    sections: {
      groups: [
        {
          title: "Always know",
          empty: "Pin a memory and your assistants are told it at the start of every conversation.",
          rules: [{ when: "equals", field: "data.always_know", value: true, label: "Always know" }],
        },
      ],
      rest: { title: "When it comes up", layout: "cards" },
    },
    topics: { title_field: "data.statement", tags_field: "data.tags" },
    table: {
      columns: [
        { field: "data.statement", label: "Memory", sortable: true },
        { field: "data.kind", label: "Kind", renderer: "badge", sortable: true },
        { field: "data.related", label: "Connected", sortable: true },
        { field: "data.tags", label: "Tags", renderer: "badge" },
      ],
    },
    sort: { field: "updated_at", dir: "desc" },
  },
  detail: {
    header: { title: "data.statement", subtitle: "data.kind", badges: ["data.tags"] },
    layout: "one_column",
    main: [{ type: "markdown", title: "Details", field: "data.details" }],
  },
  form: {
    noun: "memory",
    sections: [
      {
        title: "What to remember",
        fields: ["data.statement", "data.kind", "data.always_know"],
        essential: true,
      },
      { title: "Details", fields: ["data.details", "data.tags"] },
    ],
  },
};
