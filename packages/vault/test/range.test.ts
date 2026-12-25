import { expect, it } from "vitest";
import { placeInRange, type RangeSpec } from "../src/view/index.ts";

const ends = { from: "data.low", to: "data.high", mark: "data.usual" };
const place = (data: Record<string, unknown>, spec: RangeSpec = ends) => placeInRange(data, "data.now", spec);

it("places a number and what it is measured against between two ends", () => {
  expect(place({ now: 15, low: 10, high: 20, usual: 12 })).toEqual({
    value: 0.5,
    from: 0,
    to: 1,
    mark: 0.2,
    outside: false,
  });
  // Ends the wrong way round are the same line.
  expect(place({ now: 15, low: 20, high: 10 })).toEqual({ value: 0.5, from: 0, to: 1, outside: false });
});

it("makes room for a number beyond an end", () => {
  expect(place({ now: 30, low: 10, high: 20 })).toEqual({ value: 1, from: 0, to: 0.5, outside: true });
  expect(place({ now: -10, low: 0, high: 10 })).toEqual({ value: 0, from: 0.5, to: 1, outside: true });
});

it("without ends the mark is in the middle, so left of it is less in every note", () => {
  const mark = { mark: "data.usual" };
  expect(place({ now: 5, usual: 10 }, mark)).toMatchObject({ value: 0.25, mark: 0.5, outside: false });
  expect(place({ now: 90, usual: 10 }, mark)).toMatchObject({ value: 1, mark: 0.5, outside: true });
  expect(place({ now: 5, usual: -5 }, mark)).toBeNull();
});

it("draws nothing without a number, something to compare it with, or any distance", () => {
  expect(place({ low: 1, high: 2 })).toBeNull();
  expect(place({ now: 1, low: 1 })).toBeNull();
  expect(place({ now: 1, low: 1, high: 1 })).toBeNull();
});
