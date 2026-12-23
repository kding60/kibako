// What each built-in pack's record becomes as a note of the starter type. Anything the type has no
// place for goes under "Also saved", so nothing a person kept is dropped.
import type { ArticleData, MemoryData, RecipeData, RelationshipData, ShelfData } from "@core/packs";

export interface NoteShape {
  type: string;
  title: string;
  /** In the type's own terms, by property and section key. */
  data: Record<string, unknown>;
  /** Lines for "Also saved". */
  also: string[];
}

/** Obsidian tags have no spaces. */
const tags = (list: readonly string[]) => [...new Set(list.map((t) => t.trim().replace(/\s+/g, "-")))];
const words = (value: string | undefined) => value?.replaceAll("_", " ");
const also = (entries: Record<string, unknown>): string[] =>
  Object.entries(entries).flatMap(([label, value]) =>
    value === undefined || value === "" || (Array.isArray(value) && value.length === 0)
      ? []
      : [`${label}: ${Array.isArray(value) ? value.join(", ") : value}`],
  );
const quotes = (list: readonly { text: string; note?: string }[]) =>
  list.map((q) => (q.note ? `${q.text} (my note: ${q.note})` : q.text));

const recipe = (r: RecipeData): NoteShape => ({
  type: "recipe",
  title: r.title,
  data: {
    cuisine: r.cuisine,
    tags: tags(r.tags),
    servings: r.servings,
    prep_time: r.prep_time_minutes,
    cook_time: r.cook_time_minutes,
    calories: r.macros?.calories,
    protein: r.macros?.protein_g,
    carbs: r.macros?.carbs_g,
    fat: r.macros?.fat_g,
    rating: r.rating,
    bookmarked: r.bookmarked || undefined,
    source: r.source_url,
    ingredients: r.ingredients,
    method: r.instructions,
    my_tweaks: r.personal_tweaks,
  },
  also: r.photo?.credit
    ? [
        `Photo by ${[r.photo.credit.author, r.photo.credit.license, r.photo.credit.source_url].filter(Boolean).join(", ")}`,
      ]
    : [],
});

/** The starter type has no "client"; the word itself is kept. */
const person = (p: RelationshipData): NoteShape => ({
  type: "person",
  title: p.name,
  data: {
    relationship: p.relationship_type === "client" ? "other" : p.relationship_type,
    role: p.role,
    company: p.company,
    location: p.location,
    met: p.met_at,
    birthday: p.birthday,
    interests: p.interests,
    dietary: p.dietary_restrictions,
    email: p.emails,
    phone: p.phone,
    things_i_said_i_d_do: p.follow_ups.map(({ what, due, done }) => ({ what, due, done })),
    conversations: p.touchpoints.map((t) => ({
      date: t.date,
      what: t.channel === "other" ? `${t.summary} (other)` : t.summary,
      how: t.channel === "other" ? undefined : t.channel,
    })),
    gift_ideas: p.gift_ideas.map((g) => ({ what: g.idea, done: g.purchased })),
    notes: p.notes,
  },
  also: [
    ...also({
      Relationship: p.relationship_type === "client" ? "client" : undefined,
      // Kibako shows the later of this and the newest conversation, so an older one says nothing.
      "Last caught up": p.touchpoints.some((t) => t.date >= (p.last_contact_date ?? ""))
        ? undefined
        : p.last_contact_date,
    }),
    ...p.links.map((l) => `[${l.label}](${l.url})`),
  ],
});

const article = (a: ArticleData): NoteShape => ({
  type: "article",
  title: a.title,
  data: {
    link: a.url,
    site: a.site,
    author: a.author,
    published: a.published_date,
    category: a.category,
    tags: tags(a.tags),
    in_short: a.summary,
    key_points: a.key_points,
    quotes: quotes(a.quotes),
    my_notes: a.notes,
  },
  also: [],
});

const shelf = (s: ShelfData): NoteShape => ({
  type: "shelf",
  title: s.title,
  data: {
    kind: s.kind,
    by: s.creator,
    year: s.year,
    status: words(s.status),
    rating: s.rating,
    recommended_by: s.recommended_by,
    with: s.with,
    finished: s.finished_on,
    series: s.series && s.series_number ? `${s.series}, book ${s.series_number}` : s.series,
    link: s.url,
    tags: tags(s.tags),
    thoughts: s.thoughts,
    lines_worth_keeping: quotes(s.quotes),
    seasons: s.seasons?.map((x) => `${x.season}: ${x.note}`),
    watched_again: s.rewatches?.map((x) => ({ date: x.on, what: x.note })),
  },
  also: also({
    "Other titles": s.other_titles,
    "Number in the series": s.series ? undefined : s.series_number,
    Format: s.format,
    "Read by": s.narrator,
    "Translated by": s.translator,
    "Watched at": s.where_watched,
    "Played on": s.platform,
  }),
});

const memory = (m: MemoryData): NoteShape => ({
  type: "memory",
  title: m.statement,
  data: {
    kind: m.kind,
    always_know: m.always_know || undefined,
    tags: tags(m.tags),
    details: m.details,
  },
  also: [],
});

/** By stored pack type. The caller passes data the pack's own schema has parsed. */
export const shapes: Record<string, (data: never) => NoteShape> = {
  relationships: person,
  recipes: recipe,
  articles: article,
  shelf,
  memory,
};
