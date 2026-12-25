// Where a number stands between two others, for drawing it on a line. Pure.
import { getField } from "./get-field.ts";
import { toFiniteNumber } from "./values.ts";
import type { FieldRef, RangeSpec } from "./view.ts";

/** Places on a line, from 0 (its left end) to 1. */
export interface RangePlaces {
  value: number;
  /** The part of the line between the two ends; a number outside them makes the line longer. */
  from: number;
  to: number;
  mark?: number;
  /** The number is beyond an end of the line. */
  outside: boolean;
}

/**
 * Null when the note has nothing to compare the number with. With only a mark, the mark is in the middle of a
 * line from nothing to twice as much, so that left of it means less in every note.
 */
export function placeInRange(
  data: Record<string, unknown>,
  field: FieldRef,
  spec: RangeSpec,
): RangePlaces | null {
  const read = (ref: FieldRef | undefined) =>
    ref === undefined ? undefined : toFiniteNumber(getField(data, ref));
  const value = read(field);
  const mark = read(spec.mark);
  const [a, b] = [read(spec.from), read(spec.to)];
  const ends = a !== undefined && b !== undefined ? [a, b] : null;
  if (value === undefined) return null;
  if (!ends) {
    if (mark === undefined || mark <= 0) return null;
    const place = value / (2 * mark);
    return {
      value: Math.min(Math.max(place, 0), 1),
      from: 0,
      to: 1,
      mark: 0.5,
      outside: place < 0 || place > 1,
    };
  }
  const all = [...ends, value, ...(mark === undefined ? [] : [mark])];
  const low = Math.min(...all);
  const span = Math.max(...all) - low;
  if (span === 0) return null;
  const at = (n: number) => (n - low) / span;
  return {
    value: at(value),
    from: at(Math.min(...ends)),
    to: at(Math.max(...ends)),
    ...(mark === undefined ? {} : { mark: at(mark) }),
    outside: value < Math.min(...ends) || value > Math.max(...ends),
  };
}
