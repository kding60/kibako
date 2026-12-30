// A log is read newest first, while many are kept oldest first. It is written in the way it is read.
import { fenceTracker } from "@core/vault/view";

export interface LogOrder {
  /** The log's words in the order the page has them. */
  words: string;
  /** Where the page has an entry of the note. */
  placeOf: (index: number) => number;
  /** Words in the page's order, in the note's again. */
  back: (words: string) => string;
}

const ENTRY = /^[-*+]\s/;
const DAY = /^[-*+]\s+(\d{4}-\d\d-\d\d)/;

/** Each entry with the lines under it; null when it is not all entries. */
function entriesOf(words: string): string[] | null {
  const entries: string[][] = [];
  for (const line of words.split("\n")) {
    if (ENTRY.test(line)) entries.push([line]);
    else if (entries.length > 0) entries.at(-1)?.push(line);
    else return null;
  }
  return entries.map((lines) => lines.join("\n"));
}

const dayOf = (entry: string) => DAY.exec(entry)?.[1];

/** The heading over the entries, which stays there. */
const headOf = (words: string) => /^##[ \t][^\n]*\n\s*(?=\S)/.exec(words)?.[0] ?? "";

export function logOrder(source: string): LogOrder {
  const as: LogOrder = { words: source, placeOf: (i) => i, back: (words) => words };
  const head = headOf(source);
  const entries = entriesOf(source.slice(head.length));
  const days = entries?.map(dayOf);
  if (!entries || !days) return as;
  const oldestFirst = days.every((day, i) => day !== undefined && (i === 0 || (days[i - 1] ?? "") <= day));
  if (!oldestFirst || days[0] === days.at(-1)) return as;
  // Of one day the page keeps them as they stand.
  const order = entries
    .map((_, i) => i)
    .sort((a, b) => (days[b] ?? "").localeCompare(days[a] ?? "") || a - b);
  return {
    words: head + order.map((i) => entries[i]).join("\n"),
    placeOf: (index) => order.indexOf(index),
    back: (words) => {
      const above = headOf(words);
      const under = words.slice(above.length);
      // Another heading ends the log.
      const fenced = fenceTracker();
      const lines = under.split("\n");
      const next = lines.findIndex((line) => !fenced(line) && /^##[ \t]/.test(line));
      const log = lines
        .slice(0, next < 0 ? lines.length : next)
        .join("\n")
        .trimEnd();
      const after = under.slice(log.length);
      const now = entriesOf(after.trim() === "" ? under : log);
      if (!now) return words;
      // One without a day belongs with the one above it.
      let day = "9999";
      const sorted = now
        .map((entry) => {
          day = dayOf(entry) ?? day;
          return { entry, day };
        })
        .sort((a, b) => a.day.localeCompare(b.day));
      return above + sorted.map(({ entry }) => entry).join("\n") + (after.trim() === "" ? "" : after);
    },
  };
}
