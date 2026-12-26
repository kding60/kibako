// ViewConfig: how a type's cards and page look, as data. Made only from a type file (../type-file.ts), so
// it says no more than a type file can.

/** Where a value is in a record: `data.` and the field's key, e.g. "data.cook_time". */
export type FieldRef = string;

/** How a value is written; without one, a number as a number and anything else as text. */
export type Renderer =
  | "text"
  | "number"
  /** A number of minutes: "25 min", "1 h 30 min", "4 h". */
  | "duration"
  | "rating"
  | "date"
  /** How many entries a log has: "4×". */
  | "times"
  | "link";

export interface FieldDisplay {
  field: FieldRef;
  label: string;
  renderer?: Renderer;
  unit?: string;
  /** Always this many digits after the point. */
  decimals?: number;
  /** Highest rating (default 5). */
  max?: number;
}

/** Where a number stands: on a line from one field's number to another's, against a third's. */
export interface RangeSpec {
  /** The two ends. */
  from?: FieldRef;
  to?: FieldRef;
  /** What the number is measured against, a tick on the line. */
  mark?: FieldRef;
}

/** One figure and what makes sense of it, in a page's numbers and in a table's cells. */
export interface Figure extends FieldDisplay {
  /** What to know before reading it, the same for every note: "if its pace lasts 5 years". */
  hint?: string;
  range?: RangeSpec;
  /** A line under it, words and other fields' values in turn. */
  note?: (string | FieldDisplay)[];
}

/** How a signal line is emphasised: warn (waiting on you) or neutral. */
export type SignalTone = "warn" | "neutral";

interface SignalBase {
  field: FieldRef;
  /**
   * Text shown when the rule matches. Tokens: {relative} ("in 3 days") and {day} ("today", "Friday",
   * "Dec 19") for a date, {value} for an item's text. A token the rule cannot fill makes it not match.
   */
  label: string;
  icon?: string;
  tone?: SignalTone;
}

export type SignalRule =
  /** A date that comes round every year (YYYY-MM-DD, or --MM-DD), within the next `within_days` days. */
  | (SignalBase & { when: "upcoming"; within_days: number })
  /** The field holds exactly `value`, e.g. a ticked checkbox. */
  | (SignalBase & { when: "equals"; value: string | number | boolean })
  /**
   * The most urgent open item of a list of tasks: `overdue` (dated before today), `upcoming` (today or
   * later, within `within_days` when given) or `undated`.
   */
  | (SignalBase & {
      when: "open_item";
      label_key: string;
      date_key: string;
      done_key: string;
      due: "overdue" | "upcoming" | "undated";
      within_days?: number;
    });

/** One compact fact: an icon + value. Several fields are summed (e.g. prep + cook = total time). */
export interface Fact extends Omit<FieldDisplay, "field"> {
  field: FieldRef | FieldRef[];
  icon?: string;
}

/** A rating the person sets as they practise: from 1 to `max`, or nothing yet. */
export interface PracticeField {
  field: FieldRef;
  label: string;
  max: number;
}

export type ViewElement =
  | { type: "badge_list"; field: FieldRef; max?: number }
  /** A checkbox field, turned on and off from the card. The label is its accessible name. */
  | { type: "toggle"; field: FieldRef; label: string; icon: string }
  /** How well the person knows this, as stars they can set without opening the note. */
  | ({ type: "practice" } & PracticeField)
  /** Initials in a tinted circle (people). */
  | { type: "avatar"; field: FieldRef }
  /** The first lines of a text, e.g. an article's summary. Plain text: markdown is shown as written. */
  | { type: "excerpt"; field: FieldRef }
  /** A row of icon + value facts. */
  | { type: "facts"; items: Fact[] }
  /** "Why this matters now": the first rule that matches, e.g. "Birthday in 12 days". */
  | { type: "signal"; rules: SignalRule[] };

/** A subtitle from one field, or several joined ("Designer · Northwind"); empty parts are skipped. */
export type SubtitleSpec = FieldRef | { fields: FieldRef[]; separator: string };

/**
 * The line icons a cover without a photo may show. A closed set, drawn in one style: noodles (a bowl
 * with chopsticks), bowl (curries, stews, porridge), salad, cake (cakes and bakes), wrap (tacos, wraps),
 * pan (eggs, fried dishes), fish, dish (generic). And books (a shelf of them) for what is read or watched.
 */
export const COVER_ICONS = [
  "noodles",
  "bowl",
  "salad",
  "cake",
  "wrap",
  "pan",
  "fish",
  "dish",
  "books",
] as const;
export type CoverIcon = (typeof COVER_ICONS)[number];

/**
 * Cover band at the top of a card (and the hero of its page). With a photo the photo fills the band;
 * otherwise it is a solid tint derived from `tint_field` (same value → same colour) with a line icon.
 * `label_field` is printed on it either way. `field` is the note's name: the photo's alt text when the
 * photo has none. The header's `right` elements sit on the cover.
 */
export interface CoverSpec {
  field: FieldRef;
  tint_field?: FieldRef;
  label_field?: FieldRef;
  photo_field?: FieldRef;
  icon?: CoverIcon;
  /** Upright, 2:3, like a book's cover or a film's poster. Else 3:2. */
  tall?: true;
}

export interface CardSpec {
  cover?: CoverSpec;
  header: { title: FieldRef; subtitle?: SubtitleSpec; left?: ViewElement[]; right?: ViewElement[] };
  body: ViewElement[];
}

export type DetailBlock =
  | { type: "key_value"; title?: string; fields: FieldDisplay[] }
  | { type: "tag_list"; title?: string; field: FieldRef }
  | {
      type: "checklist";
      title?: string;
      field: FieldRef;
      label_key: string;
      /** Where a tick is saved. Without it ticks last as long as the page is open. */
      checked_key?: string;
      scalable?: boolean;
      quantity_key?: string;
      unit_key?: string;
      /**
       * A due date per item (YYYY-MM-DD): shown beside it ("due Friday"; amber once an open item is
       * overdue). With it, open items are listed by due date (undated after), done items last.
       */
      due_key?: string;
      /**
       * A number of servings. With it, a scalable checklist offers portions ("Serves 1 / 2 / 4 / 8")
       * instead of bare multipliers.
       */
      servings_field?: FieldRef;
    }
  | { type: "numbered_steps"; title?: string; field: FieldRef }
  /** A ruled list, e.g. an article's key points; "quote" sets each item as a quotation. */
  | { type: "list"; title?: string; field: FieldRef; style?: "quote" }
  | {
      type: "timeline";
      title?: string;
      field: FieldRef;
      date_key: string;
      title_key: string;
      body_key: string;
      /** Icon per `body_key` value, e.g. `{ call: "phone" }`; other values show no icon. */
      icons: Record<string, string>;
    }
  /** "note": the person's own words, set apart (in the margin beside the main column on wide screens). */
  | { type: "markdown"; title?: string; field: FieldRef; style?: "note" };

/** What the band under a page's title can hold. */
export type StripBlock =
  | { type: "stat_row"; stats: Figure[] }
  /**
   * "Why now" lines: every rule that matches, but at most one per field (the first in rule order), so
   * two rules about the same tasks never both show.
   */
  | { type: "signals"; rules: SignalRule[] }
  /** `review`: the tasks where a day to practise it again is kept, set beside the rating. */
  /** Buttons for the days of it: `plan` sets one ahead, a task that says `what`; `log` says it was done today. */
  | {
      type: "days";
      plan?: { field: FieldRef; label: string; what: string };
      log?: { field: FieldRef; label: string };
    }
  | ({ type: "practice"; review?: { field: FieldRef; label: string } } & PracticeField);

/** A field the person can set on the page. The rating they practise with is a StripBlock. */
export type FieldEdit = {
  field: FieldRef;
  label: string;
  /** It can be changed, not taken away. */
  required?: true;
} & (
  | { kind: "choice"; options: string[] }
  | { kind: "rating"; max: number }
  /** `yearly`: its year may be unknown. */
  | { kind: "date"; yearly?: true }
  | { kind: "text" | "link" | "list" | "image" }
  /** `minutes`: typed as "1 h 30 min". */
  | { kind: "number" | "minutes" }
);

/** What is written under a heading of the person's own, which is there yet to be. */
export const NEW_PLACE: FieldRef = "data.new";
/** Whether a page shows words here that the type doesn't name, whose heading is the person's too. */
export const isOwnPlace = (field: FieldRef): boolean =>
  field === NEW_PLACE || /^data\.extra_\d+$/.test(field);

export interface DetailSpec {
  header: { title: FieldRef; subtitle?: SubtitleSpec; badges?: FieldRef[] };
  strip?: StripBlock[];
  /** What can be set on the page, wherever it stands there. */
  edits?: FieldEdit[];
  main: DetailBlock[];
  /** With one, the page has two columns. */
  sidebar?: DetailBlock[];
  /**
   * "start": the sidebar leads (left on wide screens, before the main column on phones) and stays in
   * view while the main column scrolls, e.g. ingredients beside the method. "top": no column at all; it
   * is a band above the main one, which then has the whole width (code, tables). Default "end".
   */
  sidebar_position?: "start" | "end" | "top";
  /** A heading over the whole sidebar, e.g. "Things to remember". */
  sidebar_title?: string;
  /**
   * A reading mode for working from the page (e.g. "Cooking mode"): larger steps that can be ticked off
   * one by one, larger checklist rows, and the screen kept awake where the browser allows. Offered only
   * when the main column has numbered steps.
   */
  follow_along?: { label: string };
}

/**
 * Cards grouped by attention. Each group holds the records that match one of its signal rules (a record
 * joins the first group it matches); a group nothing matches is left out.
 */
export interface SectionsSpec {
  /** A checkbox: every ticked record stands between the groups and the rest, whatever group it is in too. */
  first?: { field: FieldRef; title: string };
  groups: { title: string; rules: SignalRule[] }[];
  rest: {
    title: string;
    /** Every record, A to Z, under letter dividers. */
    letters?: boolean;
    /** Every record in the order it was given in, instead of A to Z. */
    as_given?: true;
    /** "cards": the records no group holds, as full cards. The default is a compact A to Z index. */
    layout?: "cards";
  };
}

/** What stands above a collection to find a note with. The name is always one of the orders. */
export interface BrowseSpec {
  /** The rating that tells new from seen; with it, one can be picked by chance. */
  practice?: { field: FieldRef; label: string };
  /**
   * `order`: the values in the type's own order. `ticked`: a checkbox, which only asks for the ticked ones.
   * `tabs`: its values stand side by side, one press each, instead of in a menu.
   */
  filters: { field: FieldRef; label: string; order?: string[]; ticked?: true; tabs?: true }[];
  /** It opens by name, whatever the orders. */
  by_name?: true;
  /** It opens in the order it was given in, which stays one of the orders. */
  as_given?: true;
  /** The first is how the collection opens. By "value", notes stand under the value they share; by "last", the log whose last entry is the oldest comes first. */
  sorts: {
    field: FieldRef;
    label: string;
    by: "number" | "value" | "last";
    order?: string[];
    high_first?: true;
  }[];
}

/** One line for each note: its name, then these. */
export interface TableSpec {
  columns: Figure[];
  /** The day the figures are from: once above the table when it is the same for all. */
  date?: FieldDisplay;
}

export interface CollectionSpec {
  cards: CardSpec;
  browse?: BrowseSpec;
  sections?: SectionsSpec;
  /** With it the notes are lines of a table instead of cards. */
  table?: TableSpec;
  /** Home's "Coming up": a record appears there when one of these rules matches. */
  highlights?: { rules: SignalRule[] };
}

export interface ViewConfig {
  collection: CollectionSpec;
  detail: DetailSpec;
}
