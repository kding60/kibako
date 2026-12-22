// ViewConfig: declarative, Zod-validated view description (spec 01 §2). No code, only data.
import { z } from "zod";

export const FIELD_REF_PATTERN = /^data(\.[a-z_][a-z0-9_]*)+$/;

/** Dotted path relative to a record, always prefixed with `data.` (e.g. `data.macros.calories`). */
export const fieldRefSchema = z
  .string()
  .regex(FIELD_REF_PATTERN, 'Field refs look like "data.key" or "data.key.nested" (no array indexes)');

const itemKeySchema = z.string().regex(/^[a-z_][a-z0-9_]*$/, "Item keys are plain snake_case keys");

export const rendererSchema = z.enum([
  "text",
  "number",
  "badge",
  "currency",
  /** A number of minutes: "25 min", "1 h 30 min", "4 h". */
  "duration",
  "rating",
  "date",
  "markdown",
  "link",
]);

/** A top-level field of the record, e.g. "data.kind" (filters, form `when` and `variants`). */
export const topLevelRefSchema = z
  .string()
  .regex(/^data\.[a-z_][a-z0-9_]*$/, 'A top-level field, e.g. "data.kind"');

/**
 * Words that depend on another field's value (2026-12-11), e.g. by `data.kind`: `{ book: "Read with",
 * game: "Played with" }`. A value not listed keeps the plain `label`.
 */
export const labelsBySchema = z.strictObject({
  field: fieldRefSchema,
  labels: z.record(z.string().min(1).max(50), z.string().min(1).max(80)),
});

export const fieldDisplaySchema = z.strictObject({
  field: fieldRefSchema,
  label: z.string().min(1).optional(),
  /** The label by another field's value (detail key/value rows only). */
  labels_by: labelsBySchema.optional(),
  renderer: rendererSchema.optional(),
  unit: z.string().min(1).optional(),
  format: z
    .strictObject({
      currency: z
        .string()
        .regex(/^[A-Z]{3}$/, "ISO 4217 code, e.g. USD")
        .optional(),
      dateStyle: z.enum(["short", "medium", "long", "relative"]).optional(),
      max: z.number().int().positive().optional(),
    })
    .optional(),
});

export const actionSchema = z.union([
  z.strictObject({ type: z.literal("open_detail") }),
  z.strictObject({ type: z.literal("open_url"), field: fieldRefSchema }),
  z.strictObject({ type: z.literal("patch_field"), field: fieldRefSchema, toggle: z.literal(true) }),
  z.strictObject({
    type: z.literal("patch_field"),
    field: fieldRefSchema,
    value: z.union([z.string(), z.number(), z.boolean(), z.null()]),
  }),
  z.strictObject({ type: z.literal("trigger_mcp_prompt"), prompt: z.string().min(1) }),
  z.strictObject({ type: z.literal("delete") }),
]);

const metricSchema = z.strictObject({
  label: z.string().min(1),
  field: fieldRefSchema,
  unit: z.string().min(1).optional(),
  renderer: rendererSchema.optional(),
});

/** Icon name from the renderer's allow-list (lucide names, e.g. "clock"); unknown names render nothing. */
export const iconSchema = z.string().regex(/^[a-z][a-z0-9-]*$/, 'Icon names are lowercase, e.g. "clock"');

/** How a signal line is emphasised: accent (good to know), warn (needs attention), neutral. */
export const signalToneSchema = z.enum(["accent", "warn", "neutral"]);

const signalBase = {
  /**
   * Text shown when the rule matches. Tokens: {relative} ("in 3 days", "4 months ago") and {day}
   * ("today", "tomorrow", "Friday", "Dec 19") for date rules, {count}, {value}. A token the rule
   * cannot fill makes the rule not match.
   */
  label: z.string().min(1).max(80),
  /** The label by another field's value, e.g. "Reading" for a book, "Playing" for a game. */
  labels_by: labelsBySchema.optional(),
  icon: iconSchema.optional(),
  tone: signalToneSchema.optional(),
};

/** Where a `latest_date` rule looks for dates: a date field, or the `key` of each item of an array. */
const dateSourceSchema = z.strictObject({ field: fieldRefSchema, key: itemKeySchema.optional() });

/**
 * The rule variants, built twice: once as the full rule (which may carry `context`), once as the
 * context rules themselves (no nesting).
 */
function ruleVariants<E extends z.core.$ZodLooseShape>(extra: E) {
  return [
    /** A date (YYYY-MM-DD, or --MM-DD) falling within the next `within_days` days; `annual` repeats yearly. */
    z.strictObject({
      when: z.literal("upcoming"),
      field: fieldRefSchema,
      within_days: z.number().int().min(0).max(366),
      annual: z.boolean().optional(),
      ...signalBase,
      ...extra,
    }),
    /** A past date at least `days` days ago. */
    z.strictObject({
      when: z.literal("older_than"),
      field: fieldRefSchema,
      days: z.number().int().min(1).max(3650),
      ...signalBase,
      ...extra,
    }),
    /** The field has a value (non-empty string/array, any number/boolean). {relative} for dates. */
    z.strictObject({ when: z.literal("present"), field: fieldRefSchema, ...signalBase, ...extra }),
    /**
     * The field holds exactly `value` (2026-12-11), e.g. a status of "on_the_list". {value} is the
     * field's value as text.
     */
    z.strictObject({
      when: z.literal("equals"),
      field: fieldRefSchema,
      value: z.union([z.string(), z.number(), z.boolean()]),
      ...signalBase,
      ...extra,
    }),
    /** A number at least `value`. */
    z.strictObject({
      when: z.literal("at_least"),
      field: fieldRefSchema,
      value: z.number(),
      ...signalBase,
      ...extra,
    }),
    /** An array with at least `min` items (optionally only items whose `where.key` equals `where.equals`). */
    z.strictObject({
      when: z.literal("count_at_least"),
      field: fieldRefSchema,
      min: z.number().int().min(1),
      where: z
        .strictObject({ key: itemKeySchema, equals: z.union([z.string(), z.number(), z.boolean()]) })
        .optional(),
      ...signalBase,
      /** Singular form used when the count is 1, e.g. "1 gift idea to buy". */
      label_one: z.string().min(1).max(80).optional(),
      ...extra,
    }),
    /** The record was created within the last `days` days. */
    z.strictObject({
      when: z.literal("created_within"),
      days: z.number().int().min(1).max(365),
      ...signalBase,
      ...extra,
    }),
    /**
     * The latest date found in any of `sources` that is not in the future (2026-12-07), e.g. the last
     * contact on record = the later of `last_contact_date` and the newest touchpoint's `date`.
     * Matches only when some source holds a date; `within_days` / `older_than_days` narrow it.
     */
    z.strictObject({
      when: z.literal("latest_date"),
      sources: z.array(dateSourceSchema).min(1).max(4),
      within_days: z.number().int().min(0).max(3650).optional(),
      older_than_days: z.number().int().min(1).max(3650).optional(),
      ...signalBase,
      ...extra,
    }),
    /**
     * The most urgent open item of an array (2026-12-07), e.g. a follow-up or a recipe "to try": items
     * whose `done_key` is not true, ordered by `date_key` (earliest first, so overdue items lead),
     * undated items last. `due` narrows which items count: `overdue` (dated before today), `upcoming`
     * (today or later, within `within_days` when given), `undated`, or `any` (default). Tokens:
     * {value} = the item's `label_key`, {relative} / {day} = its date, {count} = how many items match.
     */
    z.strictObject({
      when: z.literal("open_item"),
      field: fieldRefSchema,
      label_key: itemKeySchema,
      date_key: itemKeySchema.optional(),
      done_key: itemKeySchema.optional(),
      due: z.enum(["overdue", "upcoming", "undated", "any"]).optional(),
      within_days: z.number().int().min(0).max(3650).optional(),
      ...signalBase,
      label_one: z.string().min(1).max(80).optional(),
      ...extra,
    }),
  ] as const;
}

/** A rule whose text is appended to another rule's line (" · 1 gift idea") when it matches. */
export const signalContextRuleSchema = z.union(ruleVariants({}));

/**
 * One rule of a `signal` element (card design, 2026-12-06). Rules are tried in order; the first
 * `max` that match are shown. Evaluated against the record and "today" in the viewer's zone.
 * `context` (2026-12-07): rules whose text is appended to this one's when they match, e.g.
 * "Birthday Friday · 1 gift idea".
 */
export const signalRuleSchema = z.union(
  ruleVariants({ context: z.array(signalContextRuleSchema).min(1).max(3).optional() }),
);

/** One compact fact: an icon + value. Several fields are summed (e.g. prep + cook = total time). */
const factSchema = z.strictObject({
  /** Accessible name (and tooltip), e.g. "Total time". */
  label: z.string().min(1),
  field: z.union([fieldRefSchema, z.array(fieldRefSchema).min(2).max(4)]),
  icon: iconSchema.optional(),
  unit: z.string().min(1).optional(),
  renderer: rendererSchema.optional(),
  format: fieldDisplaySchema.shape.format,
});

export const viewElementSchema = z.union([
  z.strictObject({
    type: z.literal("badge_list"),
    field: fieldRefSchema,
    max: z.number().int().positive().optional(),
  }),
  z.strictObject({ type: z.literal("metric_row"), metrics: z.array(metricSchema).min(1) }),
  z.strictObject({ type: z.literal("field"), display: fieldDisplaySchema }),
  z
    .strictObject({
      type: z.literal("button"),
      label: z.string().min(1).optional(),
      icon: iconSchema.optional(),
      action: actionSchema,
    })
    .refine((b) => b.label !== undefined || b.icon !== undefined, {
      message: "A button needs a label or an icon",
    }),
  /** Initials in a tinted circle (people). The tint is derived from `tint_field` (default: `field`). */
  z.strictObject({ type: z.literal("avatar"), field: fieldRefSchema, tint_field: fieldRefSchema.optional() }),
  /**
   * A few lines of a text field as a quiet paragraph, cut off after `lines` (default 2), e.g. an
   * article's summary (articles, 2026-12-10). Plain text: markdown is shown as written.
   */
  z.strictObject({
    type: z.literal("excerpt"),
    field: fieldRefSchema,
    lines: z.number().int().min(1).max(4).optional(),
  }),
  /**
   * The records this one is connected to, by name (2026-12-21), at most `max` (default 3). Links live in
   * two records' data, so the page passes them in; without them this renders nothing.
   */
  z.strictObject({ type: z.literal("connections"), max: z.number().int().min(1).max(6).optional() }),
  /** A row of icon + value facts. */
  z.strictObject({ type: z.literal("facts"), items: z.array(factSchema).min(1).max(6) }),
  /** "Why this matters now" line(s), e.g. "Birthday in 12 days". */
  z.strictObject({
    type: z.literal("signal"),
    rules: z.array(signalRuleSchema).min(1).max(12),
    max: z.number().int().min(1).max(3).optional(),
  }),
]);

/** A subtitle from one field, or several joined ("VP Engineering" + " at " + "Acme"); empty parts are skipped. */
export const subtitleSchema = z.union([
  fieldRefSchema,
  z.strictObject({
    fields: z.array(fieldRefSchema).min(2).max(4),
    separator: z.string().max(10),
    /**
     * Default true: the first letter is capitalised, for values stored lowercase ("thai"). false
     * keeps values as written, e.g. names and domains ("mcfunley.com"; articles, 2026-12-10).
     */
    capitalize: z.boolean().optional(),
  }),
]);

/**
 * The line icons a cover without a photo may show (recipe photos, 2026-12-07). A closed set, drawn
 * in one style by the dashboard: noodles (a bowl with chopsticks), bowl (curries, stews, porridge),
 * salad, cake (cakes and bakes), wrap (tacos, wraps), pan (eggs, fried dishes), fish, dish (generic).
 */
export const coverIconSchema = z.enum(["noodles", "bowl", "salad", "cake", "wrap", "pan", "fish", "dish"]);

/**
 * One rule for the cover icon: matches when the field's value (a string, or any item of a string
 * list) equals one of `any_of`, or contains one of them as a whole word or phrase ("Weeknight Pad
 * Thai" holds "pad thai", not "pa"). Case, accents and punctuation are ignored ("Ragù" ∋ "ragu").
 */
export const coverIconRuleSchema = z.strictObject({
  field: fieldRefSchema,
  any_of: z.array(z.string().trim().min(1).max(50)).min(1).max(40),
  icon: coverIconSchema,
});

/**
 * Cover band at the top of a card (and the hero of its detail page). With a photo (`photo_field`
 * holding a valid photo value) the photo fills the band; otherwise the band is a solid tint derived
 * from `tint_field` (e.g. cuisine; same value → same colour) with a dish-type line icon chosen by
 * `icon` (first matching rule, else `fallback`). `label_field` is printed on it either way. `field` is
 * the record's name: the photo's alt text when the photo has none. Header `right` elements (e.g. a
 * bookmark toggle) sit on the cover.
 */
export const coverSpecSchema = z.strictObject({
  field: fieldRefSchema,
  tint_field: fieldRefSchema.optional(),
  label_field: fieldRefSchema.optional(),
  photo_field: fieldRefSchema.optional(),
  icon: z
    .strictObject({
      rules: z.array(coverIconRuleSchema).max(24).optional(),
      fallback: coverIconSchema,
    })
    .optional(),
});

export const cardSpecSchema = z.strictObject({
  type: z.literal("card"),
  cover: coverSpecSchema.optional(),
  header: z.strictObject({
    title: fieldRefSchema,
    subtitle: subtitleSchema.optional(),
    left: z.array(viewElementSchema).optional(),
    right: z.array(viewElementSchema).optional(),
  }),
  body: z.array(viewElementSchema),
  footer: z
    .strictObject({
      left: z.array(viewElementSchema).optional(),
      right: z.array(viewElementSchema).optional(),
    })
    .optional(),
});

export const tableSpecSchema = z.strictObject({
  columns: z.array(fieldDisplaySchema.extend({ sortable: z.boolean().optional() }).strict()).min(1),
});

export const boardSpecSchema = z.strictObject({
  group_by: fieldRefSchema,
  columns: z.array(z.string().min(1)).optional(),
  card: cardSpecSchema,
});

export const timelineSpecSchema = z.strictObject({
  date_field: fieldRefSchema,
  title_field: fieldRefSchema,
  body_field: fieldRefSchema.optional(),
});

/**
 * "What does it know about Sarah?" (2026-12-21): records listed under each record of another pack they are
 * connected to, then under each value of `tags_field`, then the ones with neither. A record is
 * listed under every topic it has.
 */
export const topicsSpecSchema = z.strictObject({
  title_field: fieldRefSchema,
  tags_field: fieldRefSchema.optional(),
});

const blockTitle = z.string().min(1).optional();

const statRowBlockSchema = z.strictObject({
  type: z.literal("stat_row"),
  title: blockTitle,
  stats: z
    .array(
      z.strictObject({
        label: z.string().min(1),
        field: fieldRefSchema,
        unit: z.string().min(1).optional(),
        /** "rating" (2026-12-11): the number shown as stars out of 5, e.g. a book's rating. */
        renderer: z.literal("rating").optional(),
      }),
    )
    .min(1),
});

/**
 * "Why now" lines for the detail page (redesign pass, 2026-12-07): every rule that matches, but at
 * most one per field (the first in rule order), so "Birthday in 10 days", "Last spoke 4 months ago"
 * and "2 gift ideas to buy" can stand side by side while two rules on the same date never repeat it.
 */
const signalsBlockSchema = z.strictObject({
  type: z.literal("signals"),
  title: blockTitle,
  rules: z.array(signalRuleSchema).min(1).max(12),
});

export const detailBlockSchema = z.union([
  z.strictObject({
    type: z.literal("key_value"),
    title: blockTitle,
    fields: z.array(fieldDisplaySchema).min(1),
  }),
  statRowBlockSchema,
  z.strictObject({ type: z.literal("tag_list"), title: blockTitle, field: fieldRefSchema }),
  z.strictObject({
    type: z.literal("checklist"),
    title: blockTitle,
    field: fieldRefSchema,
    label_key: itemKeySchema.optional(),
    checked_key: itemKeySchema.optional(),
    scalable: z.boolean().optional(),
    quantity_key: itemKeySchema.optional(),
    unit_key: itemKeySchema.optional(),
    /**
     * A due date per item (YYYY-MM-DD, 2026-12-07): shown beside it ("due Friday"; amber once an open
     * item is overdue). With it, open items are listed by due date (undated after), done items last.
     */
    due_key: itemKeySchema.optional(),
    /**
     * A number of servings (a top-level field). With it, a scalable checklist offers portions
     * ("Cooking for 1 / 2 / 4 / 8") instead of bare multipliers. Requires `scalable`.
     */
    servings_field: fieldRefSchema.optional(),
  }),
  z.strictObject({ type: z.literal("numbered_steps"), title: blockTitle, field: fieldRefSchema }),
  /**
   * A ruled list (articles, 2026-12-10), e.g. an article's key points. `field` holds a list of
   * strings, or (with `label_key`) a list of objects whose `label_key` is the item's text and whose
   * optional `note_key` is a quieter line under it. `style: "quote"` sets each item as a quotation
   * (passages kept word for word); the default is a ruled list (no bullets, DESIGN.md).
   */
  z.strictObject({
    type: z.literal("list"),
    title: blockTitle,
    field: fieldRefSchema,
    label_key: itemKeySchema.optional(),
    note_key: itemKeySchema.optional(),
    style: z.literal("quote").optional(),
  }),
  z.strictObject({
    type: z.literal("timeline"),
    title: blockTitle,
    field: fieldRefSchema,
    date_key: itemKeySchema,
    title_key: itemKeySchema,
    body_key: itemKeySchema.optional(),
    /** Icon per `body_key` value, e.g. `{ call: "phone" }`; other values show no icon. */
    icons: z.record(z.string().min(1).max(50), iconSchema).optional(),
    /** Shown in place of the timeline when it has no entries; without it the block is left out. */
    empty: z.string().min(1).max(200).optional(),
    /**
     * false (2026-12-11): only the dated entries, with no "Today" row, no quiet-stretch gaps and no
     * prompt for the next one. Use it for occasions rather than a rhythm, e.g. a film's rewatches.
     */
    cadence: z.literal(false).optional(),
  }),
  z.strictObject({
    type: z.literal("markdown"),
    title: blockTitle,
    field: fieldRefSchema,
    /** "note": set as the person's own note card (a margin note beside the main column on wide screens). */
    style: z.literal("note").optional(),
  }),
  signalsBlockSchema,
  /**
   * The record's source link as a preview card (spec 08, 2026-12-08): title, site, description and
   * thumbnail from the stored preview; a plain link when there is none. The page passes the stored
   * preview in; rendering never fetches. `field` holds an http(s) URL string.
   */
  z.strictObject({ type: z.literal("link_preview"), title: blockTitle, field: fieldRefSchema }),
  /**
   * Quiet contact actions (2026-12-07): each item is an email (mailto:), a phone number (tel:) or a
   * web link (http(s) only, opens in a new tab, its domain shown). `field` holds a string, a list of
   * strings, or (for `url` with `url_key`) a list of objects with `label_key` / `url_key`.
   */
  z.strictObject({
    type: z.literal("links"),
    title: blockTitle,
    items: z
      .array(
        z.strictObject({
          field: fieldRefSchema,
          kind: z.enum(["email", "phone", "url"]),
          label_key: itemKeySchema.optional(),
          url_key: itemKeySchema.optional(),
        }),
      )
      .min(1)
      .max(6),
  }),
]);

export const detailSpecSchema = z.strictObject({
  header: z.strictObject({
    title: fieldRefSchema,
    /** One field, or several joined, exactly like a card's subtitle ("VP Engineering at Acme"). */
    subtitle: subtitleSchema.optional(),
    badges: z.array(fieldRefSchema).optional(),
  }),
  /** A band under the header across the full width: compact numbers and "why now" lines. */
  strip: z
    .array(z.union([statRowBlockSchema, signalsBlockSchema]))
    .max(4)
    .optional(),
  layout: z.enum(["one_column", "two_column"]),
  main: z.array(detailBlockSchema),
  sidebar: z.array(detailBlockSchema).optional(),
  /**
   * "start": the sidebar leads (left on wide screens, before the main column on phones) and stays in
   * view while the main column scrolls, e.g. ingredients beside the method. Default "end".
   */
  sidebar_position: z.enum(["start", "end"]).optional(),
  /** A heading over the whole sidebar, e.g. "Things to remember". */
  sidebar_title: z.string().min(1).max(60).optional(),
  /**
   * A reading mode for working from the page (e.g. "Cooking mode"): larger steps that can be ticked
   * off one by one, larger checklist rows, and the screen kept awake where the browser allows.
   * Offered only when the main column has numbered steps.
   */
  follow_along: z.strictObject({ label: z.string().min(1).max(40) }).optional(),
});

/**
 * Cards grouped by attention (redesign pass, 2026-12-07). Each group holds the records that match
 * one of its signal rules (a record joins the first group it matches; the matching rule's label is
 * shown as the reason); `rest` then lists every record, A–Z by title, optionally with letter
 * dividers. Applies to the cards layout when not searching; the table stays a flat list.
 */
export const sectionsSpecSchema = z.strictObject({
  groups: z
    .array(
      z.strictObject({
        title: z.string().min(1).max(60),
        rules: z.array(signalRuleSchema).min(1).max(6),
        /** Shown in place of the group while nothing matches; without it an empty group is left out. */
        empty: z.string().min(1).max(200).optional(),
      }),
    )
    .min(1)
    .max(4),
  rest: z.strictObject({
    title: z.string().min(1).max(60),
    letters: z.boolean().optional(),
    /**
     * "cards" (2026-12-21): the records no group holds, as full cards in the collection's order. The
     * default is a compact index of every record, A–Z.
     */
    layout: z.literal("cards").optional(),
  }),
});

/**
 * Home's "Worth a look" (2026-12-07): a record appears there when one of these rules matches (the
 * first match is its line). Across packs, lines are ordered by date: overdue first, then soonest.
 */
export const highlightsSpecSchema = z.strictObject({
  rules: z.array(signalRuleSchema).min(1).max(12),
});

export const sortSpecSchema = z.strictObject({
  field: z.union([fieldRefSchema, z.literal("updated_at"), z.literal("created_at")]),
  dir: z.enum(["asc", "desc"]),
});

/**
 * One-tap narrowing of a collection by a top-level field (2026-12-11), e.g. Shelf's "Books / Films /
 * Shows / Games". The page shows "All" plus each option as links (`?kind=book`), and the records are
 * filtered where they are read, so paging and search stay correct.
 */
export const collectionFilterSchema = z.strictObject({
  field: topLevelRefSchema,
  /** Accessible name of the filter, e.g. "Kind". */
  label: z.string().min(1).max(40),
  options: z
    .array(z.strictObject({ value: z.string().min(1).max(100), label: z.string().min(1).max(40) }))
    .min(2)
    .max(8),
});

export const collectionSpecSchema = z.strictObject({
  default_layout: z.enum(["cards", "topics", "table", "board", "timeline"]),
  filter: collectionFilterSchema.optional(),
  cards: cardSpecSchema.optional(),
  table: tableSpecSchema.optional(),
  board: boardSpecSchema.optional(),
  timeline: timelineSpecSchema.optional(),
  topics: topicsSpecSchema.optional(),
  sort: sortSpecSchema.optional(),
  sections: sectionsSpecSchema.optional(),
  highlights: highlightsSpecSchema.optional(),
});

/**
 * How the dashboard's record forms group fields (forms redesign, 2026-12-07). Each section is a
 * titled group of **top-level** fields, in order. `essential` sections are what the quick "New" sheet
 * shows; the others appear there as named disclosures. `collapsed` folds a section in the edit form
 * while it holds nothing. Fields no section names go to an "Other details" section at the end, so a
 * field added to the schema later is never lost from the form.
 */
export const formSectionSchema = z.strictObject({
  title: z.string().min(1).max(60),
  /** One line for the person, under the heading or beside the disclosure. */
  description: z.string().min(1).max(160).optional(),
  fields: z.array(fieldRefSchema).min(1).max(40),
  essential: z.boolean().optional(),
  collapsed: z.boolean().optional(),
  /**
   * Shown only while a field holds one of these values (2026-12-11), e.g. a book's series only when
   * `data.kind` is "book". The form keeps a hidden section's values; the pack's schema decides
   * whether they are valid.
   */
  when: z
    .strictObject({ field: topLevelRefSchema, in: z.array(z.string().min(1).max(50)).min(1).max(20) })
    .optional(),
});

/**
 * Form words that depend on one field's value (2026-12-11), e.g. by `data.kind`: a book's creator is
 * its "Author", a game's its "Studio", and "on_the_list" reads "Want to read". `labels` renames
 * fields; `options` renames an enum field's options.
 */
export const formVariantsSchema = z.strictObject({
  field: topLevelRefSchema,
  values: z.record(
    z.string().min(1).max(50),
    z.strictObject({
      labels: z.record(fieldRefSchema, z.string().min(1).max(60)).optional(),
      options: z
        .record(fieldRefSchema, z.record(z.string().min(1).max(50), z.string().min(1).max(60)))
        .optional(),
    }),
  ),
});

export const formSpecSchema = z.strictObject({
  /** What one record is called, lowercase: "person", "recipe" ("New person", "Add person"). */
  noun: z
    .string()
    .min(1)
    .max(40)
    .regex(/^[a-z][a-z -]*$/, "A lowercase noun, e.g. 'person'")
    .optional(),
  sections: z.array(formSectionSchema).min(1).max(12),
  /**
   * Top-level fields the forms do not show (recipe photos, 2026-12-07): values the person cannot
   * usefully type, such as a photo path. Their stored value is kept on save. Never a required field.
   */
  hidden: z.array(fieldRefSchema).min(1).max(20).optional(),
  variants: formVariantsSchema.optional(),
});

/**
 * Structural ViewConfig shape without cross-field rules. The override schema is derived from it
 * (deep partial), so cross-field rules live only in `viewConfigSchema` and run after merging.
 */
export const viewConfigShapeSchema = z.strictObject({
  collection: collectionSpecSchema,
  detail: detailSpecSchema,
  preview: cardSpecSchema.optional(),
  form: formSpecSchema.optional(),
});

export const viewConfigSchema = viewConfigShapeSchema.superRefine((view, ctx) => {
  const layout = view.collection.default_layout;
  if (view.collection[layout] === undefined) {
    ctx.addIssue({
      code: "custom",
      path: ["collection", layout],
      message: `default_layout "${layout}" requires collection.${layout}`,
    });
  }
  view.detail.main.concat(view.detail.sidebar ?? []).forEach((block) => {
    if (block.type === "list" && block.note_key !== undefined && block.label_key === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["detail"],
        message: "a list's note_key requires label_key (a list of objects)",
      });
    }
  });
  const hasSidebar = view.detail.sidebar !== undefined;
  if (view.detail.layout === "two_column" && !hasSidebar) {
    ctx.addIssue({
      code: "custom",
      path: ["detail", "sidebar"],
      message: "two_column layout requires a sidebar",
    });
  }
  view.detail.main.concat(view.detail.sidebar ?? []).forEach((block) => {
    if (block.type === "checklist" && block.servings_field !== undefined && block.scalable !== true) {
      ctx.addIssue({
        code: "custom",
        path: ["detail"],
        message: "a checklist's servings_field requires scalable: true",
      });
    }
  });
  if (view.detail.layout === "one_column" && (view.detail.sidebar_position || view.detail.sidebar_title)) {
    ctx.addIssue({
      code: "custom",
      path: ["detail", "sidebar_position"],
      message: "sidebar_position and sidebar_title need a two_column layout",
    });
  }
  const seenFields = new Set<string>();
  const seenTitles = new Set<string>();
  view.form?.sections.forEach((section, i) => {
    const title = section.title.trim().toLowerCase();
    if (seenTitles.has(title)) {
      ctx.addIssue({
        code: "custom",
        path: ["form", "sections", i, "title"],
        message: `form section "${section.title}" appears twice`,
      });
    }
    seenTitles.add(title);
    section.fields.forEach((field, j) => {
      if (field.split(".").length !== 2) {
        ctx.addIssue({
          code: "custom",
          path: ["form", "sections", i, "fields", j],
          message: `form fields are top-level keys ("data.x"), got "${field}"`,
        });
      }
      if (seenFields.has(field)) {
        ctx.addIssue({
          code: "custom",
          path: ["form", "sections", i, "fields", j],
          message: `"${field}" is in more than one form section`,
        });
      }
      seenFields.add(field);
    });
  });
  view.form?.hidden?.forEach((field, j) => {
    if (field.split(".").length !== 2) {
      ctx.addIssue({
        code: "custom",
        path: ["form", "hidden", j],
        message: `hidden form fields are top-level keys ("data.x"), got "${field}"`,
      });
    }
    if (seenFields.has(field)) {
      ctx.addIssue({
        code: "custom",
        path: ["form", "hidden", j],
        message: `"${field}" is both in a form section and hidden`,
      });
    }
    seenFields.add(field);
  });
  if (view.detail.layout === "one_column" && hasSidebar) {
    ctx.addIssue({
      code: "custom",
      path: ["detail", "sidebar"],
      message: "sidebar is only allowed in two_column layout",
    });
  }
});

export type FieldRef = z.infer<typeof fieldRefSchema>;
export type Renderer = z.infer<typeof rendererSchema>;
export type FieldDisplay = z.infer<typeof fieldDisplaySchema>;
export type ViewAction = z.infer<typeof actionSchema>;
export type ViewElement = z.infer<typeof viewElementSchema>;
export type CardSpec = z.infer<typeof cardSpecSchema>;
export type CoverSpec = z.infer<typeof coverSpecSchema>;
export type CollectionFilter = z.infer<typeof collectionFilterSchema>;
export type CoverIcon = z.infer<typeof coverIconSchema>;
export type CoverIconRule = z.infer<typeof coverIconRuleSchema>;
export type SubtitleSpec = z.infer<typeof subtitleSchema>;
export type SignalRule = z.infer<typeof signalRuleSchema>;
export type SignalContextRule = z.infer<typeof signalContextRuleSchema>;
export type HighlightsSpec = z.infer<typeof highlightsSpecSchema>;
export type SignalTone = z.infer<typeof signalToneSchema>;
export type FactSpec = z.infer<typeof factSchema>;
export type TableSpec = z.infer<typeof tableSpecSchema>;
export type BoardSpec = z.infer<typeof boardSpecSchema>;
export type TimelineSpec = z.infer<typeof timelineSpecSchema>;
export type TopicsSpec = z.infer<typeof topicsSpecSchema>;
export type DetailBlock = z.infer<typeof detailBlockSchema>;
export type DetailSpec = z.infer<typeof detailSpecSchema>;
export type SectionsSpec = z.infer<typeof sectionsSpecSchema>;
export type CollectionSpec = z.infer<typeof collectionSpecSchema>;
export type ViewConfig = z.infer<typeof viewConfigSchema>;
export type FormSpec = z.infer<typeof formSpecSchema>;
export type FormSection = z.infer<typeof formSectionSchema>;
export type FormVariants = z.infer<typeof formVariantsSchema>;
export type LabelsBy = z.infer<typeof labelsBySchema>;
