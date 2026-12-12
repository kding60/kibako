import type { CardSpec, SignalRule, ViewConfig } from "@core/domain";

// Shelf (2026-12-11): what you thought of the books, films, shows and games in your life, not a
// catalogue of them (dedicated apps already log what you own or played). Text first, like Articles:
// cover art is portrait and the demo cannot ship it, so the card leads with the title, who made it,
// your rating and your own words. Nothing here nags: no counts of what is left on the list, no "still
// reading?", nothing on Home. Every title is a card, newest first (review, 2026-12-11): attention
// sections put the to-watch list above everything you loved, which made it read as a backlog, and a
// board by status was a progress pipeline, so the board groups by kind instead.

const fromWhom: SignalRule = {
  when: "present",
  field: "data.recommended_by",
  label: "Recommended by {value}",
  icon: "message-circle",
};

// The status in the kind's own words: "Reading" a book, "Playing" a game.
const status: SignalRule[] = [
  {
    when: "equals",
    field: "data.status",
    value: "started",
    label: "Started",
    labels_by: {
      field: "data.kind",
      labels: { book: "Reading", film: "Watching", show: "Watching", game: "Playing" },
    },
    icon: "clock",
    context: [{ when: "present", field: "data.recommended_by", label: "from {value}" }],
  },
  {
    when: "equals",
    field: "data.status",
    value: "on_the_list",
    label: "On the list",
    labels_by: {
      field: "data.kind",
      labels: { book: "Want to read", film: "Want to watch", show: "Want to watch", game: "Want to play" },
    },
    icon: "bookmark",
    context: [{ when: "present", field: "data.recommended_by", label: "from {value}" }],
  },
  {
    when: "equals",
    field: "data.status",
    value: "set_aside",
    label: "Set aside",
    labels_by: {
      field: "data.kind",
      labels: { film: "Stopped watching", show: "Stopped watching", game: "Stopped playing" },
    },
    icon: "archive",
  },
];

/** Form words per kind: who made it, who you shared it with, and the status options. */
const statusWords = (verb: string, past: string, ing: string, stopped: string) => ({
  on_the_list: `Want to ${verb}`,
  started: ing,
  finished: past,
  set_aside: stopped,
});

const shelfCard: CardSpec = {
  type: "card",
  header: {
    title: "data.title",
    // "Book · Susanna Clarke · 2020": only the kind's first letter is capitalised.
    subtitle: { fields: ["data.kind", "data.creator", "data.year"], separator: " · " },
  },
  body: [
    {
      type: "facts",
      items: [{ label: "Rating", field: "data.rating", renderer: "rating", format: { max: 5 } }],
    },
    { type: "excerpt", field: "data.thoughts", lines: 3 },
    { type: "signal", rules: [...status, fromWhom] },
  ],
};

export const shelfView: ViewConfig = {
  collection: {
    default_layout: "cards",
    // One tap to see only books, films, shows or games.
    filter: {
      field: "data.kind",
      label: "Kind",
      options: [
        { value: "book", label: "Books" },
        { value: "film", label: "Films" },
        { value: "show", label: "Shows" },
        { value: "game", label: "Games" },
      ],
    },
    cards: shelfCard,
    table: {
      columns: [
        { field: "data.title", label: "Title", sortable: true },
        { field: "data.rating", label: "Rating", renderer: "rating", format: { max: 5 }, sortable: true },
        { field: "data.kind", label: "Kind", renderer: "badge", sortable: true },
        { field: "data.creator", label: "By", sortable: true },
        { field: "data.year", label: "Year", sortable: true },
        { field: "data.status", label: "Status", renderer: "badge", sortable: true },
        { field: "data.recommended_by", label: "Recommended by", sortable: true },
      ],
    },
    // The column already says what kind it is, so its cards name only who made it and when.
    board: {
      group_by: "data.kind",
      columns: ["book", "film", "show", "game"],
      card: {
        ...shelfCard,
        header: {
          title: "data.title",
          subtitle: { fields: ["data.creator", "data.year"], separator: " · ", capitalize: false },
        },
      },
    },
    // What you loved first: highest rated, then everything without a rating yet (what is on the list
    // or under way), each group newest first. Newest first alone put the to-watch list on top, since
    // recommendations are usually the latest records.
    sort: { field: "data.rating", dir: "desc" },
  },
  detail: {
    header: {
      title: "data.title",
      subtitle: { fields: ["data.kind", "data.creator", "data.year"], separator: " · " },
      badges: ["data.tags"],
    },
    // Under the title: your stars, and where it stands or who suggested it (so the sidebar does not
    // repeat the status).
    strip: [
      { type: "stat_row", stats: [{ label: "Your rating", field: "data.rating", renderer: "rating" }] },
      { type: "signals", rules: [...status, fromWhom] },
    ],
    // Your words down the main column ("Thoughts": on a title you haven't started they may be what a
    // friend said about it); beside them, when you finished it and where it came from.
    layout: "two_column",
    main: [
      { type: "markdown", title: "Thoughts", field: "data.thoughts" },
      {
        type: "list",
        title: "Lines worth keeping",
        field: "data.quotes",
        label_key: "text",
        note_key: "note",
        style: "quote",
      },
      // A show's seasons, each with a line; a film's rewatches, newest first.
      { type: "list", title: "Seasons", field: "data.seasons", label_key: "season", note_key: "note" },
      {
        type: "timeline",
        title: "Rewatches",
        field: "data.rewatches",
        date_key: "on",
        title_key: "note",
        cadence: false,
      },
    ],
    sidebar: [
      {
        type: "key_value",
        title: "Details",
        fields: [
          { field: "data.series", label: "Series" },
          { field: "data.series_number", label: "Number in series" },
          { field: "data.format", label: "Format", renderer: "badge" },
          { field: "data.narrator", label: "Narrated by" },
          { field: "data.translator", label: "Translated by" },
          { field: "data.where_watched", label: "Seen at" },
          { field: "data.platform", label: "Played on" },
          {
            field: "data.with",
            label: "With",
            renderer: "text",
            labels_by: {
              field: "data.kind",
              labels: { book: "Read with", film: "Watched with", show: "Watched with", game: "Played with" },
            },
          },
          {
            field: "data.finished_on",
            label: "Finished",
            renderer: "date",
            format: { dateStyle: "long" },
          },
          { field: "data.other_titles", label: "Other titles", renderer: "text" },
        ],
      },
      { type: "link_preview", field: "data.url" },
    ],
  },
  form: {
    noun: "entry",
    sections: [
      {
        title: "What it is",
        fields: ["data.title", "data.kind", "data.creator", "data.year"],
        essential: true,
      },
      {
        title: "Thoughts",
        description: "Your rating and your own words. For something on the list, why you want to get to it.",
        fields: ["data.status", "data.rating", "data.thoughts"],
        essential: true,
      },
      { title: "Lines worth keeping", fields: ["data.quotes"] },
      // What only one kind has, shown while the kind is set to it.
      {
        title: "The book",
        fields: ["data.series", "data.series_number", "data.format", "data.narrator", "data.translator"],
        collapsed: true,
        when: { field: "data.kind", in: ["book"] },
      },
      {
        title: "The film",
        fields: ["data.where_watched", "data.rewatches"],
        collapsed: true,
        when: { field: "data.kind", in: ["film"] },
      },
      {
        title: "Seasons",
        fields: ["data.seasons"],
        collapsed: true,
        when: { field: "data.kind", in: ["show"] },
      },
      {
        title: "The game",
        fields: ["data.platform"],
        collapsed: true,
        when: { field: "data.kind", in: ["game"] },
      },
      {
        title: "Details",
        fields: [
          "data.recommended_by",
          "data.with",
          "data.finished_on",
          "data.other_titles",
          "data.tags",
          "data.url",
        ],
        collapsed: true,
      },
    ],
    variants: {
      field: "data.kind",
      values: {
        book: {
          labels: { "data.creator": "Author", "data.with": "Read with" },
          options: { "data.status": statusWords("read", "Read", "Reading", "Set aside") },
        },
        film: {
          labels: { "data.creator": "Director", "data.with": "Watched with" },
          options: { "data.status": statusWords("watch", "Watched", "Watching", "Stopped watching") },
        },
        show: {
          labels: { "data.creator": "Created by", "data.with": "Watched with" },
          options: { "data.status": statusWords("watch", "Watched", "Watching", "Stopped watching") },
        },
        game: {
          labels: { "data.creator": "Studio", "data.with": "Played with" },
          options: { "data.status": statusWords("play", "Played", "Playing", "Stopped playing") },
        },
      },
    },
  },
};
