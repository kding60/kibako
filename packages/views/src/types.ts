// Plain data in, markup out: the views never read or fetch anything themselves.

/** A note as the views need it. */
export interface ViewRecord {
  id: string;
  type: string;
  title?: string;
  data: Record<string, unknown>;
}

export type PatchResult = { ok: true } | { ok: false; message: string };

/**
 * Saves one field of the note whose page is open; with `index`, only that item of a list. A task with a `due`
 * and no `done` is given that day (null: taken away), or added when there is no `index`. `{ day, done }` puts a day in a log, or
 * takes it back.
 */
export type PatchFieldFn = (fieldRef: string, value: unknown, index?: number) => Promise<PatchResult>;

export interface ViewActions {
  detailHref: (record: ViewRecord) => string;
  /** Saves one field of a card's note. Without it the card's buttons are disabled. */
  patchField?: (record: ViewRecord, fieldRef: string, value: unknown) => Promise<PatchResult>;
}

/** What every card of a collection is drawn with. */
export interface CollectionProps<C> {
  records: readonly ViewRecord[];
  config: C;
  actions: ViewActions;
  now: Date;
  /** The viewer's IANA zone: "today" for signals. */
  timeZone: string;
}
