// A type file (`_types/recipe.md`): prose for people and assistants, plus one ```yaml block that says
// which fields and sections a note of this type has and how its card and page look. The block is turned
// into a Zod schema that notes are checked against and a ViewConfig that the shared views draw.

import { isMap, LineCounter, parseDocument } from "yaml";
import * as z from "zod";
import { parseTaskItem } from "./items.ts";
import { firstParagraph, labelOf, type Problem, plain, slug, splitNote } from "./text.ts";
import {
  type BrowseSpec,
  type CardSpec,
  COVER_ICONS,
  type DetailBlock,
  type Fact,
  type FieldDisplay,
  type FieldEdit,
  type Figure,
  parseDay,
  type SectionsSpec,
  type SignalRule,
  type StripBlock,
  type ViewConfig,
  type ViewElement,
} from "./view/index.ts";

/** The vault folder that holds the type files. */
export const TYPES_FOLDER = "_types";

/** "_types/recipe.md" → "recipe"; null for any other file, one in a folder inside `_types` too. */
export function typeIdAt(path: string): string | null {
  return /^_types\/([^/]+)\.md$/.exec(path)?.[1] ?? null;
}

const KEY = /^[a-z][a-z0-9_]*$/;
const keySchema = z.string().regex(KEY, "Use lowercase letters, numbers and underscores, e.g. cook_time");
const labelSchema = z.string().trim().min(1).max(60);
const iconSchema = z.string().regex(/^[a-z][a-z0-9-]*$/, 'Icon names are lowercase, e.g. "map-pin"');

export const FIELD_KINDS = [
  "text",
  "number",
  "rating",
  "minutes",
  "checkbox",
  "date",
  "list",
  "choice",
  "link",
  "image",
] as const;
export type FieldKind = (typeof FIELD_KINDS)[number];

export const SECTION_KINDS = ["checklist", "tasks", "steps", "list", "log", "text"] as const;

const fieldObject = z.strictObject({
  type: z.enum(FIELD_KINDS),
  label: labelSchema.optional(),
  /** Icon on the card's fact row, e.g. "map-pin". */
  icon: iconSchema.optional(),
  /** Shown after a number, e.g. "kcal". */
  unit: z.string().min(1).max(20).optional(),
  /** A number: always this many digits after the point. */
  decimals: z.number().int().min(0).max(4).optional(),
  /** A number: what to know before reading it, beside its label. */
  hint: z.string().trim().min(1).max(60).optional(),
  /** Highest rating (default 5). */
  max: z.number().int().min(2).max(10).optional(),
  /** The values a choice may have. */
  options: z.array(z.string().min(1)).min(1).max(50).optional(),
  /** A date that comes round every year, e.g. a birthday: the card says so in the two weeks before. */
  yearly: z.boolean().optional(),
  /**
   * A checkbox only the person ticks: every assistant is told the ticked notes at the start of a
   * conversation, and the collection leads with them.
   */
  pin: z.boolean().optional(),
  /**
   * A rating of how well the person knows this: they set it from the collection too, notes without one are
   * new, and the collection offers one by chance.
   */
  practice: z.boolean().optional(),
  /** A number: ordered by it, the highest come first. */
  high_first: z.boolean().optional(),
  /** A number, drawn on a line: between two number fields, against a third, or both. */
  range: z
    .strictObject({ from: keySchema.optional(), to: keySchema.optional(), mark: keySchema.optional() })
    .optional(),
  /** A number: the line under it, with other fields' values, e.g. "usually {usual_margin}%". */
  note: z.string().trim().min(1).max(120).optional(),
  required: z.boolean().optional(),
});

const sectionObject = z.strictObject({
  type: z.enum(SECTION_KINDS),
  /** Other headings read as this section, e.g. Directions for Method. */
  also: z.array(z.string().min(1)).max(10).optional(),
  /** checklist: read quantities ("200 g rice") and offer to scale them. */
  scalable: z.boolean().optional(),
  /** checklist: the number field holding how many the quantities serve. */
  servings: keySchema.optional(),
  /** tasks: put open items on the card, and lead the collection with the notes that have some. */
  remind: z.boolean().optional(),
  /** tasks: a button on the page that sets a day for it; these are the words of the task it writes. */
  plan: z.string().trim().min(1).max(60).optional(),
  /**
   * log: how many times is on the card, the collection can be ordered by the last one, and a button on the page
   * writes today's. For what the person makes or does, not for people.
   */
  count: z.boolean().optional(),
  /** list: "quote"; text: "note" (a card for the person's own words). */
  style: z.enum(["quote", "note"]).optional(),
  required: z.boolean().optional(),
});

const showSchema = z.union([
  keySchema,
  z.strictObject({ sum: z.array(keySchema).min(2).max(4), label: labelSchema, icon: iconSchema.optional() }),
]);

/** What a press in Kibako AI says to the assistant, about the note or the collection that is open. */
const askSchema = z
  .array(
    z.union([
      labelSchema.transform((label): Starter => ({ label, say: label })),
      z
        .strictObject({
          label: labelSchema,
          say: z.string().trim().min(1).max(600),
          /** Only puts the words in the box: the person writes the rest, such as what they did there. */
          finish: z.boolean().optional(),
        })
        .transform((s): Starter => s),
    ]),
  )
  .min(1)
  .max(4);

export interface Starter {
  label: string;
  say: string;
  finish?: boolean;
}

export const typeFileSchema = z.strictObject({
  /** The collection, e.g. "Recipes". */
  name: labelSchema,
  /** One of them, lowercase, e.g. "recipe". */
  noun: labelSchema.optional(),
  /** What the collection is listed under, with others that say the same, e.g. "Study". */
  category: labelSchema.optional(),
  /** Where new notes go. */
  folder: z.string().trim().min(1),
  icon: z.string().optional(),
  fields: z.record(keySchema, z.union([z.enum(FIELD_KINDS), fieldObject])).default({}),
  sections: z.record(z.string().min(1), z.union([z.enum(SECTION_KINDS), sectionObject])).default({}),
  card: z
    .strictObject({
      cover: z
        .union([
          keySchema,
          z.strictObject({
            image: keySchema.optional(),
            tint: keySchema.optional(),
            label: keySchema.optional(),
            icon: z.enum(COVER_ICONS).optional(),
            /** Upright, for book covers and posters. */
            tall: z.boolean().optional(),
          }),
        ])
        .optional(),
      /** The note's initials in a circle, for people. */
      avatar: z.boolean().optional(),
      subtitle: z.union([keySchema, z.array(keySchema).min(1).max(4)]).optional(),
      show: z.array(showSchema).max(6).optional(),
      /** The first lines of a text field or section. */
      excerpt: z.string().min(1).optional(),
      /** A checkbox field toggled from the card. */
      bookmark: keySchema.optional(),
    })
    .default({}),
  page: z
    .strictObject({
      badges: z.array(keySchema).max(6).optional(),
      stats: z.array(keySchema).max(6).optional(),
      /** Field keys and section headings for the side column, in order. */
      side: z.array(z.string().min(1)).max(20).optional(),
      side_title: labelSchema.optional(),
      side_first: z.boolean().optional(),
      /** The side as a band above the main column, which then has the whole width. */
      side_top: z.boolean().optional(),
      /** Name of the big-text mode for pages with steps, e.g. "Cooking mode". */
      mode: z.string().trim().min(1).max(40).optional(),
      /** What Kibako AI offers beside one of these notes. */
      ask: askSchema.optional(),
    })
    .default({}),
  collection: z
    .strictObject({
      style: z.enum(["cards", "index", "table"]).default("cards"),
      /** table: the fields beside the name, one column each. */
      columns: z.array(keySchema).min(1).max(6).optional(),
      /** table: the date field that says from when its figures are. */
      date: keySchema.optional(),
      /** index: the heading over the A to Z list, e.g. "Everyone". */
      title: labelSchema.optional(),
      /** index: the checkbox whose ticked notes stand above the A to Z list, and come first after an @. */
      first: keySchema.optional(),
      /** The choice field whose options stand above the collection, one press each. */
      tabs: keySchema.optional(),
      /** Fields to narrow the collection by. */
      filter: z.array(keySchema).max(4).optional(),
      /** Fields to order it by, besides the title; it opens in the order of the first. */
      sort: z.array(keySchema).max(5).optional(),
      /** What Kibako AI offers beside the collection. */
      ask: askSchema.optional(),
    })
    .default({ style: "cards" }),
});

export type FieldDef = z.infer<typeof fieldObject> & { key: string; label: string };
export type SectionDef = z.infer<typeof sectionObject> & { key: string; heading: string };

export interface VaultType {
  /** The type file's name, and the value of a note's `kibako` property. */
  id: string;
  name: string;
  noun: string;
  /** What the collection is listed under; null when it stands on its own. */
  category: string | null;
  /** The first sentence under the file's heading: what these notes are, in the person's words. */
  about: string;
  folder: string;
  icon: string;
  fields: FieldDef[];
  sections: SectionDef[];
  /** What a note's values must be. */
  schema: z.ZodObject;
  /** How its cards and pages look. */
  view: ViewConfig;
  /** What Kibako AI offers beside a note of the type, and beside all of them. */
  ask: { note: Starter[]; collection: Starter[] };
}

export type TypeResult = { type: VaultType | null; problems: Problem[] };

const ref = (key: string) => `data.${key}`;
/** A property of every type. One with a checkbox of that name means the same by it. */
const ARCHIVED = "archived";
/** Keys the note format itself uses, and two that reach Object.prototype. */
const RESERVED = new Set(["title", "kibako", ARCHIVED, "constructor", "prototype"]);

export const isoOrYearly = z
  .string()
  .refine(
    (text) => parseDay(text) !== undefined,
    "Use a real date: YYYY-MM-DD (or --MM-DD when the year is unknown)",
  );

function fieldSchema(f: FieldDef): z.ZodType {
  switch (f.type) {
    case "text":
      return z.string();
    case "number":
      return z.number();
    case "minutes":
      return z.number().nonnegative();
    case "rating":
      return z
        .number()
        .min(0)
        .max(f.max ?? 5);
    case "checkbox":
      return z.boolean();
    case "date":
      return isoOrYearly;
    case "list":
      return z.array(z.string());
    case "choice":
      return z.enum(f.options as [string, ...string[]]);
    case "link":
      return z.url({ protocol: /^https?$/, error: "Use a web link starting with http:// or https://" });
    case "image":
      return z.strictObject({ src: z.string(), alt: z.string() });
  }
}

function sectionSchema(s: SectionDef): z.ZodType {
  switch (s.type) {
    case "checklist":
      return z.array(
        z.strictObject({
          item: z.string(),
          quantity: z.number().optional(),
          unit: z.string().optional(),
          note: z.string().optional(),
        }),
      );
    case "tasks":
      return z.array(z.strictObject({ what: z.string(), done: z.boolean(), due: z.string().optional() }));
    case "log":
      return z.array(z.strictObject({ date: z.string(), what: z.string(), how: z.string().optional() }));
    case "steps":
    case "list":
      return z.array(z.string());
    case "text":
      return z.string();
  }
}

function display(f: FieldDef): FieldDisplay {
  const base = { field: ref(f.key), label: f.label };
  switch (f.type) {
    case "rating":
      return { ...base, renderer: "rating", max: f.max ?? 5 };
    case "minutes":
      return { ...base, renderer: "duration" };
    case "date":
      return { ...base, renderer: "date" };
    case "link":
      return { ...base, renderer: "link" };
    case "number":
      return {
        ...base,
        renderer: "number",
        ...(f.unit ? { unit: f.unit } : {}),
        ...(f.decimals === undefined ? {} : { decimals: f.decimals }),
      };
    default:
      return base;
  }
}

/** The parts of a field's `note`: words and the names between braces, in turn. */
const NOTE_FIELD = /\{([^{}]*)\}/g;
const namesIn = (note: string | undefined) =>
  [...(note ?? "").matchAll(NOTE_FIELD)].map((m) => (m[1] ?? "").trim());

/** How the person sets a field on the page; undefined when it is changed in the note itself. */
function edit(f: FieldDef): FieldEdit | undefined {
  const base = { field: ref(f.key), label: f.label, ...(f.required ? { required: true as const } : {}) };
  if (f.type === "choice") return { ...base, kind: "choice", options: f.options ?? [] };
  if (f.type === "rating" && !f.practice) return { ...base, kind: "rating", max: f.max ?? 5 };
  if (f.type === "date") return { ...base, kind: "date", ...(f.yearly ? { yearly: true as const } : {}) };
  if (f.type === "rating" || f.type === "checkbox") return undefined;
  return { ...base, kind: f.type };
}

function figure(f: FieldDef, byKey: ReadonlyMap<string, FieldDef>): Figure {
  const { from, to, mark } = f.range ?? {};
  return {
    ...display(f),
    ...(f.hint ? { hint: f.hint } : {}),
    ...(f.range
      ? {
          range: {
            ...(from ? { from: ref(from) } : {}),
            ...(to ? { to: ref(to) } : {}),
            ...(mark ? { mark: ref(mark) } : {}),
          },
        }
      : {}),
    ...(f.note
      ? {
          note: f.note.split(NOTE_FIELD).flatMap((part, i): (string | FieldDisplay)[] => {
            if (i % 2 === 0) return part === "" ? [] : [part];
            const named = byKey.get(part.trim());
            return named ? [display(named)] : [];
          }),
        }
      : {}),
  };
}

function sectionBlock(s: SectionDef): DetailBlock {
  const base = { title: s.heading, field: ref(s.key) };
  switch (s.type) {
    case "checklist":
      return {
        type: "checklist",
        ...base,
        label_key: "item",
        ...(s.scalable
          ? {
              scalable: true,
              quantity_key: "quantity",
              unit_key: "unit",
              ...(s.servings ? { servings_field: ref(s.servings) } : {}),
            }
          : {}),
      };
    case "tasks":
      return { type: "checklist", ...base, label_key: "what", checked_key: "done", due_key: "due" };
    case "steps":
      return { type: "numbered_steps", ...base };
    case "list":
      return { type: "list", ...base, ...(s.style === "quote" ? { style: "quote" as const } : {}) };
    case "log":
      return {
        type: "timeline",
        ...base,
        date_key: "date",
        title_key: "what",
        body_key: "how",
        icons: {
          in_person: "users",
          call: "phone",
          video: "video",
          message: "message-circle",
          email: "mail",
          event: "calendar",
        },
      };
    case "text":
      return { type: "markdown", ...base, ...(s.style === "note" ? { style: "note" as const } : {}) };
  }
}

/** Open items of the `remind` sections, most urgent first, then dates that are coming round. */
function signalRules(
  fields: FieldDef[],
  sections: SectionDef[],
): Record<"tasks" | "dates" | "all" | "soon", SignalRule[]> {
  const tasks = sections
    .filter((s) => s.type === "tasks" && s.remind)
    .flatMap((s): SignalRule[] => {
      const base = {
        when: "open_item",
        field: ref(s.key),
        label_key: "what",
        date_key: "due",
        done_key: "done",
        icon: "list-todo",
      } as const;
      return [
        { ...base, due: "overdue", label: "{value} · was due {relative}", tone: "warn" },
        { ...base, due: "upcoming", label: "{value} · due {day}" },
        { ...base, due: "undated", label: "{value}" },
      ];
    });
  const dates = fields
    .filter((f) => f.type === "date" && f.yearly)
    .map(
      (f): SignalRule => ({
        when: "upcoming",
        field: ref(f.key),
        within_days: 14,
        label: `${f.label} {day}`,
        icon: f.icon ?? "cake",
      }),
    );
  // Home shows what is late or due within a week; a task with no date waits on the note's own card.
  const soon = tasks.flatMap((rule) => {
    if (rule.when !== "open_item" || rule.due === "undated") return [];
    return [rule.due === "upcoming" ? { ...rule, within_days: 7 } : rule];
  });
  return { tasks, dates, all: [...tasks, ...dates], soon: [...soon, ...dates] };
}

/** What a collection can be ordered by. */
const SORTABLE: FieldKind[] = ["text", "choice", "number", "rating", "minutes"];

type TypeFile = z.infer<typeof typeFileSchema>;

function buildView(file: TypeFile, fields: FieldDef[], sections: SectionDef[]): ViewConfig {
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const { card, page, collection } = file;
  const signals = signalRules(fields, sections);
  const known = fields.find((f) => f.practice);
  const practice = known && {
    type: "practice" as const,
    field: ref(known.key),
    label: known.label,
    max: known.max ?? 5,
  };

  const image = fields.find((f) => f.type === "image")?.key;
  const coverSpec =
    typeof card.cover === "string" ? { image: card.cover } : (card.cover ?? (image ? { image } : null));
  const subtitleKeys = card.subtitle === undefined ? [] : [card.subtitle].flat();
  const subtitle =
    subtitleKeys.length > 1
      ? { fields: subtitleKeys.map(ref), separator: " · " }
      : subtitleKeys[0]
        ? ref(subtitleKeys[0])
        : undefined;

  const used = new Set([
    ...subtitleKeys,
    ...(card.bookmark ? [card.bookmark] : []),
    ...(image ? [image] : []),
  ]);
  const show =
    card.show ??
    fields
      .filter(
        (f) => ["rating", "minutes", "choice", "number", "date", "list"].includes(f.type) && !used.has(f.key),
      )
      .slice(0, 4)
      .map((f) => f.key);
  const facts: Fact[] = [];
  const badgeLists: ViewElement[] = [];
  for (const item of show) {
    if (typeof item === "object") {
      const minutes = item.sum.every((k) => byKey.get(k)?.type === "minutes");
      facts.push({
        label: item.label,
        field: item.sum.map(ref),
        ...(item.icon || minutes ? { icon: item.icon ?? "clock" } : {}),
        ...(minutes ? { renderer: "duration" as const } : {}),
      });
      continue;
    }
    const f = byKey.get(item);
    if (!f || f === known) continue;
    if (f.type === "list") {
      badgeLists.push({ type: "badge_list", field: ref(f.key), max: 3 });
      continue;
    }
    const icon = f.icon ?? (f.type === "minutes" ? "clock" : f.type === "date" ? "calendar" : undefined);
    facts.push({ ...display(f), ...(icon ? { icon } : {}) });
  }

  const counted = sections.filter((s) => s.count);
  for (const s of counted)
    facts.push({ field: ref(s.key), label: s.heading, renderer: "times", icon: "calendar-check" });

  const cards: CardSpec = {
    ...(coverSpec
      ? {
          cover: {
            field: "data.title",
            ...(coverSpec.tint ? { tint_field: ref(coverSpec.tint) } : {}),
            ...(coverSpec.label ? { label_field: ref(coverSpec.label) } : {}),
            ...(coverSpec.image ? { photo_field: ref(coverSpec.image) } : {}),
            ...(coverSpec.icon ? { icon: coverSpec.icon } : {}),
            ...(coverSpec.tall ? { tall: true as const } : {}),
          },
        }
      : {}),
    header: {
      title: "data.title",
      ...(subtitle ? { subtitle } : {}),
      ...(card.avatar ? { left: [{ type: "avatar", field: "data.title" } as const] } : {}),
      ...(card.bookmark
        ? {
            right: [
              {
                type: "toggle",
                field: ref(card.bookmark),
                label: byKey.get(card.bookmark)?.label ?? "Bookmark",
                icon: byKey.get(card.bookmark)?.icon ?? (byKey.get(card.bookmark)?.pin ? "pin" : "bookmark"),
              } as const,
            ],
          }
        : {}),
    },
    body: [
      ...(facts.length > 0 ? [{ type: "facts", items: facts } as const] : []),
      ...(card.excerpt ? [{ type: "excerpt", field: ref(slug(card.excerpt)) } as const] : []),
      ...badgeLists,
      ...(practice ? [practice] : []),
      ...(signals.all.length > 0 ? [{ type: "signal", rules: signals.all } as const] : []),
    ],
  };

  // ---- Page: everything the type names is placed somewhere, so nothing a note holds is hidden. ----
  const badges = page.badges ?? fields.filter((f) => f.key === "tags" && f.type === "list").map((f) => f.key);
  const stats = (
    page.stats ??
    fields
      .filter((f) => f.type === "minutes" || f.type === "number")
      .slice(0, 5)
      .map((f) => f.key)
  ).filter((key) => key !== known?.key);
  const placed = new Set([
    ...badges,
    ...stats,
    // Said in the line under its figure.
    ...stats.flatMap((key) => namesIn(byKey.get(key)?.note)),
    ...subtitleKeys,
    ...(image ? [image] : []),
    // Written on the cover, which opens the page too. A tall one has it only on its card.
    ...(coverSpec?.label && !coverSpec.tall ? [coverSpec.label] : []),
  ]);
  if (card.bookmark) placed.add(card.bookmark);
  if (known) placed.add(known.key);

  const sideNames = page.side ?? sections.filter((s) => s.type === "checklist").map((s) => s.heading);
  const side: DetailBlock[] = [];
  const main: DetailBlock[] = [];
  const addField = (f: FieldDef, to: DetailBlock[]) => {
    placed.add(f.key);
    if (f.type === "list") {
      to.push({ type: "tag_list", title: f.label, field: ref(f.key) });
      return;
    }
    // Neighbouring facts share one table.
    const last = to.at(-1);
    if (last?.type === "key_value") last.fields.push(display(f));
    else to.push({ type: "key_value", fields: [display(f)] });
  };
  const sideSections = new Set<string>();
  for (const name of sideNames) {
    const section = sections.find((s) => s.key === slug(name));
    const field = byKey.get(name);
    if (section) {
      sideSections.add(section.key);
      side.push(sectionBlock(section));
    } else if (field && field !== known) addField(field, side);
  }
  for (const s of sections) if (!sideSections.has(s.key)) main.push(sectionBlock(s));
  for (const f of fields) if (!placed.has(f.key) && f.type !== "image") addField(f, side);

  const again = sections.find((s) => s.type === "tasks" && s.remind && !s.plan);
  const planned = sections.find((s) => s.plan);
  const [log] = counted;
  const strip: StripBlock[] = [
    ...(practice
      ? [{ ...practice, ...(again ? { review: { field: ref(again.key), label: again.heading } } : {}) }]
      : []),
    ...(stats.length > 0
      ? [
          {
            type: "stat_row" as const,
            stats: stats.flatMap((key) => {
              const f = byKey.get(key);
              if (!f) return [];
              // Minutes stay a number here, as wide as the others.
              return [
                f.type === "minutes" ? { field: ref(key), label: f.label, unit: "min" } : figure(f, byKey),
              ];
            }),
          },
        ]
      : []),
    ...(planned || log
      ? [
          {
            type: "days" as const,
            ...(planned?.plan
              ? { plan: { field: ref(planned.key), label: planned.heading, what: planned.plan } }
              : {}),
            ...(log ? { log: { field: ref(log.key), label: log.heading } } : {}),
          },
        ]
      : []),
    // Not the tasks: they are on the page themselves, to be ticked.
    ...(signals.dates.length > 0 ? [{ type: "signals" as const, rules: signals.dates }] : []),
  ];

  const twoColumn = side.length > 0 && main.length > 0;
  const edits = fields.flatMap((f) => edit(f) ?? []);
  const pin = fields.find((f) => f.pin);
  const first = byKey.get(collection.first ?? "");
  const sectionsSpec: SectionsSpec | undefined = pin
    ? {
        groups: [
          {
            title: pin.label,
            rules: [{ when: "equals", field: ref(pin.key), value: true, label: pin.label }],
          },
        ],
        rest: { title: collection.title ?? `All ${file.name.toLowerCase()}`, layout: "cards" },
      }
    : collection.style === "index"
      ? {
          ...(first ? { first: { field: ref(first.key), title: first.label } } : {}),
          groups: [
            {
              title: (again ?? planned)?.heading ?? "Coming up",
              rules: signals.tasks.length > 0 ? signals.tasks : signals.all,
            },
          ],
          rest: { title: collection.title ?? `All ${file.name.toLowerCase()}`, letters: true },
        }
      : undefined;

  const ordered = (f: FieldDef) => (f.options ? { order: f.options } : {});
  const named = (keys: string[] | undefined) => (keys ?? []).flatMap((key) => byKey.get(key) ?? []);
  const columns = named(collection.columns);
  const [date] = named(collection.date ? [collection.date] : []);
  // A heading of a table orders it, so what has one is among the orders. Not plain text: notes stand under the
  // value they share, and few would share one.
  const sorts = [
    ...new Set([
      ...named(collection.sort),
      ...columns.filter((f) => SORTABLE.includes(f.type) && f.type !== "text"),
    ]),
  ];
  const { tabs } = collection;
  const lately = counted.map((s) => ({
    field: ref(s.key),
    label: `${s.heading} longest ago`,
    by: "last" as const,
  }));
  const asked = known || collection.tabs || collection.filter || sorts.length > 0;
  const browse: BrowseSpec | undefined =
    asked || lately.length > 0
      ? {
          ...(known ? { practice: { field: ref(known.key), label: known.label } } : {}),
          filters: [...new Set(named([...(tabs ? [tabs] : []), ...(collection.filter ?? [])]))]
            // The collection has a menu for that already.
            .filter((f) => f.key !== ARCHIVED)
            .map((f) => ({
              field: ref(f.key),
              label: f.label,
              ...ordered(f),
              ...(f.type === "checkbox" ? { ticked: true as const } : {}),
              ...(f.key === tabs ? { tabs: true as const } : {}),
            })),
          ...(asked
            ? (sorts.length === 0 && lately.length > 0) || (columns.length > 0 && !collection.sort)
              ? { by_name: true as const }
              : {}
            : collection.style === "cards"
              ? { as_given: true as const }
              : { by_name: true as const }),
          sorts: [
            ...sorts.map((f) => ({
              field: ref(f.key),
              label: f.label,
              by: f.type === "text" || f.type === "choice" ? ("value" as const) : ("number" as const),
              ...ordered(f),
              ...(f.high_first ? { high_first: true as const } : {}),
            })),
            ...lately,
          ],
        }
      : undefined;

  return {
    collection: {
      cards,
      ...(browse ? { browse } : {}),
      // Groups need at least one rule; a type with nothing to remind about is a plain A to Z list.
      ...(sectionsSpec?.first || sectionsSpec?.groups[0]?.rules.length ? { sections: sectionsSpec } : {}),
      ...(columns.length > 0
        ? {
            table: {
              columns: columns.map((f) => figure(f, byKey)),
              ...(date ? { date: display(date) } : {}),
            },
          }
        : {}),
      ...(signals.soon.length > 0 ? { highlights: { rules: signals.soon } } : {}),
    },
    detail: {
      header: {
        title: "data.title",
        ...(subtitle ? { subtitle } : {}),
        ...(badges.length > 0 ? { badges: badges.map(ref) } : {}),
      },
      ...(strip.length > 0 ? { strip } : {}),
      ...(edits.length > 0 ? { edits } : {}),
      main: twoColumn ? main : [...main, ...side],
      ...(twoColumn ? { sidebar: side } : {}),
      ...(twoColumn && page.side_first ? { sidebar_position: "start" as const } : {}),
      ...(twoColumn && page.side_top ? { sidebar_position: "top" as const } : {}),
      ...(twoColumn && page.side_title ? { sidebar_title: page.side_title } : {}),
      ...(page.mode ? { follow_along: { label: page.mode } } : {}),
    },
  };
}

/** Names in `card`, `page` and `sections` that no field or section has, or that cannot be shown there. */
function referenceProblems(
  file: TypeFile,
  fields: FieldDef[],
  sections: SectionDef[],
): { path: string[]; message: string }[] {
  const kinds = new Map(fields.map((f) => [f.key, f.type]));
  const out: { path: string[]; message: string }[] = [];
  const need = (key: string | undefined, path: string[], allowed?: FieldKind[]) => {
    if (key === undefined) return;
    const kind = kinds.get(key);
    if (kind === undefined) out.push({ path, message: `"${key}" is not one of this type's fields` });
    else if (allowed && !allowed.includes(kind)) {
      out.push({ path, message: `"${key}" is a ${kind} field; this needs ${allowed.join(" or ")}` });
    }
  };
  const words: FieldKind[] = ["text", "choice"];
  const { card, page } = file;
  if (typeof card.cover === "string") need(card.cover, ["card", "cover"], ["image"]);
  else if (card.cover) {
    need(card.cover.image, ["card", "cover", "image"], ["image"]);
    need(card.cover.tint, ["card", "cover", "tint"], words);
    need(card.cover.label, ["card", "cover", "label"], words);
  }
  for (const key of [card.subtitle ?? []].flat()) need(key, ["card", "subtitle"], [...words, "number"]);
  need(card.bookmark, ["card", "bookmark"], ["checkbox"]);
  for (const item of card.show ?? []) {
    if (typeof item === "object")
      for (const key of item.sum) need(key, ["card", "show"], ["minutes", "number"]);
    else need(item, ["card", "show"], ["text", "number", "rating", "minutes", "date", "list", "choice"]);
  }
  if (card.excerpt !== undefined) {
    const key = slug(card.excerpt);
    if (kinds.get(key) !== "text" && !sections.some((s) => s.key === key && s.type === "text"))
      out.push({ path: ["card", "excerpt"], message: `"${card.excerpt}" is not a text field or section` });
  }
  for (const key of page.badges ?? []) need(key, ["page", "badges"], ["text", "choice", "list"]);
  for (const key of page.stats ?? []) need(key, ["page", "stats"], ["minutes", "number", "rating"]);
  for (const name of page.side ?? []) {
    if (!kinds.has(name) && !sections.some((s) => s.key === slug(name))) {
      out.push({ path: ["page", "side"], message: `"${name}" is not a field or a section of this type` });
    }
  }
  need(file.collection.tabs, ["collection", "tabs"], ["choice"]);
  for (const key of file.collection.filter ?? [])
    need(key, ["collection", "filter"], ["text", "choice", "list", "checkbox"]);
  for (const key of file.collection.sort ?? []) need(key, ["collection", "sort"], SORTABLE);
  const { style, columns } = file.collection;
  for (const key of columns ?? []) need(key, ["collection", "columns"], [...SORTABLE, "date", "list"]);
  if (style === "table" && !columns)
    out.push({ path: ["collection", "style"], message: "A table needs columns, e.g. [cook_time, cuisine]" });
  need(file.collection.date, ["collection", "date"], ["date"]);
  need(file.collection.first, ["collection", "first"], ["checkbox"]);
  if (file.collection.first && (style !== "index" || fields.some((f) => f.pin)))
    out.push({ path: ["collection", "first"], message: "first is for style: index, without a pin field" });
  for (const name of ["columns", "date"] as const)
    if (style !== "table" && file.collection[name])
      out.push({ path: ["collection", name], message: `${name} is for style: table` });
  if (style === "table" && fields.some((f) => f.pin || f.practice))
    out.push({
      path: ["collection", "style"],
      message: "A table has no place for a pin or practice field; use cards or index",
    });
  if (page.side_first && page.side_top)
    out.push({ path: ["page", "side_top"], message: "Choose one of side_first and side_top" });
  if (page.mode && !sections.some((s) => s.type === "steps")) {
    out.push({ path: ["page", "mode"], message: "A mode needs a section of type steps" });
  }
  for (const s of sections) {
    const path = ["sections", s.heading];
    need(s.servings, path, ["number"]);
    if (s.servings && !s.scalable) out.push({ path, message: "servings needs scalable: true" });
    if (s.scalable && s.type !== "checklist") out.push({ path, message: "scalable is for checklists" });
    if (s.remind && s.type !== "tasks") out.push({ path, message: "remind is for tasks" });
    if (s.plan && !(s.type === "tasks" && s.remind))
      out.push({ path, message: "plan is for tasks with remind: true" });
    if (s.plan && parseTaskItem(`[ ] ${s.plan}`).item.what !== s.plan)
      out.push({ path, message: "plan is plain words, without markdown or a date" });
    if (s.count && s.type !== "log") out.push({ path, message: "count is for logs" });
    for (const name of ["plan", "count"] as const)
      if (s[name] && sections.find((other) => other[name]) !== s)
        out.push({ path, message: `Only one section can have ${name}` });
    if (s.style === "quote" && s.type !== "list") out.push({ path, message: "style: quote is for lists" });
    if (s.style === "note" && s.type !== "text") out.push({ path, message: "style: note is for text" });
  }
  for (const f of fields) {
    const path = ["fields", f.key];
    if (f.type === "choice" && !f.options) out.push({ path, message: "A choice needs options" });
    if (f.type !== "choice" && f.options) out.push({ path, message: "options is for choices" });
    if (f.yearly && f.type !== "date") out.push({ path, message: "yearly is for dates" });
    if (f.practice && f.type !== "rating") out.push({ path, message: "practice is for ratings" });
    if (f.practice && fields.find((other) => other.practice) !== f)
      out.push({ path, message: "Only one rating can have practice" });
    if (f.pin && f.type !== "checkbox") out.push({ path, message: "pin is for checkboxes" });
    for (const name of ["decimals", "hint", "high_first", "range", "note"] as const)
      if (f[name] !== undefined && f.type !== "number") out.push({ path, message: `${name} is for numbers` });
    for (const key of Object.values(f.range ?? {})) need(key, [...path, "range"], ["number"]);
    if (f.range && (f.range.from === undefined) !== (f.range.to === undefined))
      out.push({ path: [...path, "range"], message: "A range needs both from and to, or neither" });
    if (f.range && !f.range.from && !f.range.mark)
      out.push({ path: [...path, "range"], message: "A range needs from and to, or a mark" });
    for (const key of namesIn(f.note)) need(key, [...path, "note"], [...SORTABLE, "date", "list"]);
    if (RESERVED.has(f.key) && !(f.key === ARCHIVED && f.type === "checkbox"))
      out.push({ path, message: `"${f.key}" is reserved; choose another name` });
  }
  const seen = new Map<string, string>(fields.map((f) => [f.key, `field "${f.key}"`]));
  for (const s of sections) {
    for (const name of [s.heading, ...(s.also ?? [])]) {
      const key = slug(name);
      const path = ["sections", s.heading];
      if (!KEY.test(key))
        out.push({ path, message: `The heading "${name}" needs to start with a letter a-z` });
      else if (seen.has(key)) out.push({ path, message: `"${name}" clashes with the ${seen.get(key)}` });
      else if (RESERVED.has(key))
        out.push({ path, message: `"${name}" is reserved; choose another heading` });
      seen.set(key, `section "${s.heading}"`);
    }
  }
  return out;
}

/** The first ```yaml block of a type file and the line it starts on. */
function yamlBlock(text: string): { source: string; firstLine: number } | null {
  const { lines, bodyStart } = splitNote(text);
  const start = lines.findIndex((l, i) => i >= bodyStart && /^```ya?ml\s*$/i.test(l));
  if (start < 0) return null;
  const end = lines.findIndex((l, i) => i > start && /^```\s*$/.test(l));
  return { source: lines.slice(start + 1, end < 0 ? undefined : end).join("\n"), firstLine: start + 2 };
}

/** A type file may go straight to its yaml; then it says nothing about itself. */
function aboutOf(text: string): string {
  const first = firstParagraph(text);
  return /^(?:```|---|\*\*|[-*] )/.test(first) ? "" : plain(first).replace(/([.!?])\s.*$/, "$1");
}

/** Read `_types/<id>.md`. A type with problems is not used, so notes are never shown half-configured. */
export function parseTypeFile(id: string, text: string): TypeResult {
  const fail = (line: number, message: string): TypeResult => ({
    type: null,
    problems: [{ line, message, severity: "error" }],
  });
  if (!/^[a-z][a-z0-9_]{1,63}$/.test(id)) {
    return fail(1, `Name type files in lowercase with underscores, e.g. "${slug(id) || "recipe"}.md"`);
  }
  const block = yamlBlock(text);
  if (!block) return fail(1, "A type file needs a ```yaml block that lists its fields and sections");

  const counter = new LineCounter();
  const doc = parseDocument(block.source, { lineCounter: counter });
  const lineOf = (offset: number | undefined) =>
    block.firstLine + (offset === undefined ? 0 : counter.linePos(offset).line - 1);
  const [syntax] = doc.errors;
  if (syntax) return fail(lineOf(syntax.pos[0]), `YAML: ${syntax.message.split("\n")[0]}`);
  /** The line of the deepest key of `path` that is written in the file. */
  const lineAt = (path: readonly PropertyKey[]): number => {
    let line = block.firstLine;
    let node: unknown = doc.contents;
    for (const segment of path) {
      if (!isMap(node)) break;
      const pair = node.items.find((p) => String((p.key as { value?: unknown })?.value) === String(segment));
      if (!pair) break;
      line = lineOf((pair.key as { range?: [number, number, number] }).range?.[0]);
      node = pair.value;
    }
    return line;
  };

  const parsed = typeFileSchema.safeParse(doc.toJS());
  if (!parsed.success) {
    return {
      type: null,
      problems: parsed.error.issues.map((i) => ({
        line: lineAt(i.code === "unrecognized_keys" ? [...i.path, i.keys[0] ?? ""] : i.path),
        message: `${i.path.join(".") || "type"}: ${describeIssue(i)}`,
        severity: "error" as const,
      })),
    };
  }
  const file = parsed.data;
  const fields = Object.entries(file.fields).map(([key, spec]): FieldDef => {
    const def = typeof spec === "string" ? { type: spec } : spec;
    return { ...def, key, label: ("label" in def && def.label) || labelOf(key) };
  });
  const sections = Object.entries(file.sections).map(
    ([heading, spec]): SectionDef => ({
      ...(typeof spec === "string" ? { type: spec } : spec),
      key: slug(heading),
      heading,
    }),
  );
  const wrong = referenceProblems(file, fields, sections);
  if (wrong.length > 0) {
    return {
      type: null,
      problems: wrong.map((p) => ({
        line: lineAt(p.path),
        message: `${p.path.join(".")}: ${p.message}`,
        severity: "error" as const,
      })),
    };
  }

  const shape: Record<string, z.ZodType> = {
    title: z.string().trim().min(1),
    archived: z.boolean().optional(),
  };
  for (const f of fields) shape[f.key] = f.required ? fieldSchema(f) : fieldSchema(f).optional();
  for (const s of sections) shape[s.key] = s.required ? sectionSchema(s) : sectionSchema(s).optional();

  return {
    type: {
      id,
      name: file.name,
      noun: file.noun ?? id.replace(/_/g, " "),
      category: file.category ?? null,
      about: aboutOf(text),
      folder: file.folder.replace(/^\/+|\/+$/g, ""),
      icon: file.icon ?? "file-text",
      fields,
      sections,
      schema: z.strictObject(shape),
      view: buildView(file, fields, sections),
      ask: { note: file.page.ask ?? [], collection: file.collection.ask ?? [] },
    },
    problems: [],
  };
}

function describeIssue(issue: z.core.$ZodIssue): string {
  if (issue.code === "unrecognized_keys")
    return `unknown setting ${issue.keys.map((k) => `"${k}"`).join(", ")}`;
  if (issue.code === "invalid_union") {
    // The object form's own complaints say more than "Invalid input".
    const inner = issue.errors.flat().find((e) => e.path.length > 0 || e.code === "unrecognized_keys");
    if (inner) return `${inner.path.join(".")}${inner.path.length > 0 ? ": " : ""}${describeIssue(inner)}`;
    const values = issue.errors.flat().find((e) => e.code === "invalid_value");
    if (values) return describeIssue(values);
  }
  if (issue.code === "invalid_value") return `use one of ${issue.values.map(String).join(", ")}`;
  return issue.message;
}
