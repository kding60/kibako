import { describe, expect, it } from "vitest";
import { getField } from "../src/view/index.ts";

describe("getField", () => {
  const data = { title: "Soup", macros: { calories: 0 }, tags: ["a"], nil: null };

  it("reads nested paths", () => {
    expect(getField(data, "data.title")).toBe("Soup");
    expect(getField(data, "data.macros.calories")).toBe(0);
    expect(getField(data, "data.tags")).toEqual(["a"]);
    expect(getField(data, "data.nil")).toBeNull();
  });

  it("returns undefined on misses and malformed refs", () => {
    expect(getField(data, "data.missing")).toBeUndefined();
    expect(getField(data, "data.title.length")).toBeUndefined();
    expect(getField(data, "data.tags.length")).toBeUndefined();
    expect(getField(data, "data.nil.x")).toBeUndefined();
    expect(getField(data, "title")).toBeUndefined();
    expect(getField(data, "data")).toBeUndefined();
    expect(getField(data, "data..title")).toBeUndefined();
    expect(getField(null, "data.title")).toBeUndefined();
    expect(getField("str", "data.length")).toBeUndefined();
  });

  it.each([
    "data.__proto__",
    "data.constructor",
    "data.prototype",
    "data.macros.__proto__",
    "data.constructor.name",
  ])("refuses unsafe segment %s", (ref) => {
    const tricky = JSON.parse(
      '{"__proto__":{"x":1},"constructor":{"name":"evil"},"prototype":1,"macros":{}}',
    );
    expect(getField(tricky, ref)).toBeUndefined();
    expect(getField({}, ref)).toBeUndefined();
  });

  it("does not read inherited properties", () => {
    expect(getField({}, "data.hasOwnProperty")).toBeUndefined();
    expect(getField({}, "data.toString")).toBeUndefined();
  });
});
