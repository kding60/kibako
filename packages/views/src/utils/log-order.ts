// A log is read newest first, while many are kept oldest first. It is written in the way it is read.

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

export function logOrder(source: string): LogOrder {
  const as: LogOrder = { words: source, placeOf: (i) => i, back: (words) => words };
  const entries = entriesOf(source);
  const days = entries?.map(dayOf);
  if (!entries || !days) return as;
  const oldestFirst = days.every((day, i) => day !== undefined && (i === 0 || (days[i - 1] ?? "") <= day));
  if (!oldestFirst || days[0] === days.at(-1)) return as;
  // Of one day the page keeps them as they stand.
  const order = entries
    .map((_, i) => i)
    .sort((a, b) => (days[b] ?? "").localeCompare(days[a] ?? "") || a - b);
  return {
    words: order.map((i) => entries[i]).join("\n"),
    placeOf: (index) => order.indexOf(index),
    back: (words) => {
      const now = entriesOf(words);
      if (!now) return words;
      // One without a day belongs with the one above it.
      let day = "9999";
      return now
        .map((entry) => {
          day = dayOf(entry) ?? day;
          return { entry, day };
        })
        .sort((a, b) => a.day.localeCompare(b.day))
        .map(({ entry }) => entry)
        .join("\n");
    },
  };
}
