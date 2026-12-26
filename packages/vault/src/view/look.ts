// How the person wants to see a collection: over what its type says, and kept with the collection's own view.
// Pure. A new choice here must make sense for every type.
import type { CardSpec, CollectionSpec, FieldRef, ViewElement } from "./view.ts";

export type Layout = "cards" | "list" | "table";

/** What is not here is as the type has it. */
export interface Look {
  layout?: Layout;
  /** Of cards. */
  size?: "small" | "large";
  /** One line for each note in a list, and only the figures in a table. */
  compact?: true;
  pictures?: false;
  /** Parts left out, by the ids `partsOf` gives them. */
  hidden: readonly string[];
}

export const PLAIN_LOOK: Look = { hidden: [] };
export const isPlain = (look: Look): boolean =>
  look.hidden.length === 0 && Object.values(look).every((v) => v === undefined || v === look.hidden);

/** The names these are saved under in the view of a base, where the person can read them. */
export const LOOK_KEYS = {
  layout: "layout",
  size: "cardSize",
  compact: "rowSpacing",
  pictures: "pictures",
  hidden: "hidden",
} as const;

/** What was saved. Anything else, such as a word typed in the file by hand, is as if nothing was. */
export function readLook(get: (key: string) => unknown): Look {
  const layout = get(LOOK_KEYS.layout);
  const size = get(LOOK_KEYS.size);
  const hidden = get(LOOK_KEYS.hidden);
  return {
    ...(layout === "cards" || layout === "list" || layout === "table" ? { layout } : {}),
    ...(size === "small" || size === "large" ? { size } : {}),
    ...(get(LOOK_KEYS.compact) === "compact" ? { compact: true } : {}),
    ...(get(LOOK_KEYS.pictures) === false ? { pictures: false } : {}),
    hidden: Array.isArray(hidden) ? hidden.filter((id): id is string => typeof id === "string") : [],
  };
}

/** What to save, by its name; null is nothing. */
export const savedLook = (look: Look): Record<string, unknown> => ({
  [LOOK_KEYS.layout]: look.layout ?? null,
  [LOOK_KEYS.size]: look.size ?? null,
  [LOOK_KEYS.compact]: look.compact ? "compact" : null,
  [LOOK_KEYS.pictures]: look.pictures === false ? false : null,
  [LOOK_KEYS.hidden]: look.hidden.length > 0 ? [...look.hidden] : null,
});

const usual = ({ table, sections }: CollectionSpec): Layout =>
  table ? "table" : sections && sections.rest.layout !== "cards" ? "list" : "cards";

/** A table needs columns, which only its type can name. */
export const layoutsOf = ({ table }: CollectionSpec): Layout[] => [
  "cards",
  "list",
  ...(table ? (["table"] as const) : []),
];

export function layoutOf(config: CollectionSpec, look: Look): Layout {
  return look.layout && layoutsOf(config).includes(look.layout) ? look.layout : usual(config);
}

/** The same look in another layout. The type's own is not kept, so that it follows the type. */
export function inLayout(config: CollectionSpec, look: Look, layout: Layout): Look {
  const { layout: _, ...rest } = look;
  return layout === usual(config) ? rest : { ...rest, layout };
}

/** Whether its cards have a photo, a tint or initials to leave out. */
export const isPictured = ({ cards }: CollectionSpec): boolean =>
  cards.cover !== undefined || (cards.header.left ?? []).some((el) => el.type === "avatar");

/** The id of the line under the name. A space keeps it apart from every field's own. */
export const SUBTITLE = "under the name";
const idOf = (field: FieldRef | FieldRef[]) =>
  [field]
    .flat()
    .map((f) => f.replace(/^data\./, ""))
    .join("+");
const named = (field: FieldRef) => {
  const words = idOf(field).replaceAll("_", " ");
  return words.charAt(0).toLocaleUpperCase("en-US") + words.slice(1);
};

export interface Part {
  id: string;
  name: string;
  /** What it is, as not every note or layout has room for each. */
  of: "subtitle" | "column" | "fact" | "excerpt" | "tags";
  field: FieldRef | FieldRef[];
}

/** What each note can show in this layout besides its name, for the person to leave out. */
export function shownParts(config: CollectionSpec, layout: Layout): Part[] {
  const { header, body } = config.cards;
  const { subtitle: under } = header;
  const subtitle: Part[] =
    under === undefined
      ? []
      : [
          {
            id: SUBTITLE,
            name: "Line under the name",
            of: "subtitle",
            field: typeof under === "string" ? under : under.fields,
          },
        ];
  if (layout === "table")
    return [
      ...subtitle,
      ...(config.table?.columns ?? []).map(
        (c): Part => ({ id: idOf(c.field), name: c.label, of: "column", field: c.field }),
      ),
    ];
  return [
    ...subtitle,
    ...body.flatMap((el): Part[] => {
      if (el.type === "facts")
        return el.items.map((i) => ({ id: idOf(i.field), name: i.label, of: "fact", field: i.field }));
      if (layout === "cards" && (el.type === "excerpt" || el.type === "badge_list"))
        return [
          {
            id: idOf(el.field),
            name: named(el.field),
            of: el.type === "excerpt" ? "excerpt" : "tags",
            field: el.field,
          },
        ];
      return [];
    }),
  ];
}

function withoutPictures({ cover, header, body }: CardSpec, layout: Layout): CardSpec {
  const { left, subtitle, ...rest } = header;
  const fields = subtitle === undefined ? [] : typeof subtitle === "string" ? [subtitle] : subtitle.fields;
  // What was written on a card's cover is said under the name instead. A list never had it.
  const label = layout === "cards" ? cover?.label_field : undefined;
  const under =
    label && !fields.includes(label)
      ? { fields: [label, ...fields], separator: typeof subtitle === "object" ? subtitle.separator : " · " }
      : subtitle;
  const others = (left ?? []).filter((el) => el.type !== "avatar");
  return {
    header: {
      ...rest,
      ...(under === undefined ? {} : { subtitle: under }),
      ...(others.length > 0 ? { left: others } : {}),
    },
    body,
  };
}

function withoutParts(cards: CardSpec, hidden: readonly string[]): CardSpec {
  if (hidden.length === 0) return cards;
  const { subtitle, ...header } = cards.header;
  const keep = (field: FieldRef | FieldRef[]) => !hidden.includes(idOf(field));
  return {
    ...cards,
    header: subtitle === undefined || hidden.includes(SUBTITLE) ? header : { ...header, subtitle },
    body: cards.body.flatMap((el): ViewElement[] => {
      if (el.type === "facts") {
        const items = el.items.filter((i) => keep(i.field));
        return items.length > 0 ? [{ ...el, items }] : [];
      }
      return (el.type === "excerpt" || el.type === "badge_list") && !keep(el.field) ? [] : [el];
    }),
  };
}

/** The collection as the person wants to see it. The same object when they changed nothing. */
export function dressed(config: CollectionSpec, look: Look): CollectionSpec {
  if (isPlain(look)) return config;
  const { table, sections, cards, ...rest } = config;
  const layout = layoutOf(config, look);
  const kept = layout === usual(config);
  return {
    ...rest,
    cards: withoutParts(look.pictures === false ? withoutPictures(cards, layout) : cards, look.hidden),
    ...(layout === "table" && table
      ? { table: { ...table, columns: table.columns.filter((c) => !look.hidden.includes(idOf(c.field))) } }
      : {}),
    // A card says itself what waits, so as cards nothing has to stand above the others for it.
    ...(kept && sections ? { sections } : {}),
    ...(!kept && layout === "list"
      ? {
          sections: {
            groups: sections?.groups ?? [],
            rest: { title: sections?.rest.title ?? "All", as_given: true },
          },
        }
      : {}),
  };
}
