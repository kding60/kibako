// Recipe photos and the no-photo cover (spec 01 "Change (2026-12-07): recipe photos"; uploads: spec 07).
import { type CoverSpec, coverIcon, coverPhoto, packJsonSchema, validateRecord } from "@core/domain";
import { describe, expect, it } from "vitest";
import { fixtures, recipesPack } from "../src/index.ts";

const base = {
  title: "Pad Thai",
  ingredients: [{ item: "rice noodles" }],
  instructions: ["Cook."],
};
const MEDIA_ID = "5f0c2a9e-1b3d-4c6e-8f7a-9b0c1d2e3f4a";
const photo = { src: `/media/${MEDIA_ID}`, alt: "Pad thai with lime" };
const cover = recipesPack.view.collection.cards?.cover as CoverSpec;

describe("recipes: photo field", () => {
  it("accepts an uploaded photo, with or without a credit", () => {
    expect(validateRecord(recipesPack, { ...base, photo }).ok).toBe(true);
    const credited = {
      ...photo,
      credit: {
        author: "Jane Doe",
        license: "CC BY 2.0",
        source_url: "https://commons.wikimedia.org/wiki/File:Pad_thai.jpg",
      },
    };
    expect(validateRecord(recipesPack, { ...base, photo: credited }).ok).toBe(true);
  });

  it.each([
    "https://example.com/a.jpg",
    "http://example.com/a.jpg",
    "//example.com/a.jpg",
    "/recipe-photos//a.jpg",
    "/recipe-photos/../secret.jpg",
    "/recipe-photos/..jpg",
    "/recipe-photos/sub/a.jpg",
    "/recipe-photos/a.jpg?x=1",
    "/recipe-photos/a.svg",
    "/recipe-photos/A.jpg",
    "/other/a.jpg",
    "recipe-photos/a.jpg",
    "data:image/png;base64,AAAA",
    "javascript:alert(1)",
    "/recipe-photos/-a.jpg",
    "",
    `/media/${MEDIA_ID}?size=l`,
    `/media/${MEDIA_ID}/`,
    `/media/${MEDIA_ID.toUpperCase()}`,
    `/media/../${MEDIA_ID}`,
    `//media/${MEDIA_ID}`,
    "/media/not-a-uuid",
    `https://example.com/media/${MEDIA_ID}`,
  ])("rejects src %j", (src) => {
    const res = validateRecord(recipesPack, { ...base, photo: { ...photo, src } });
    expect(res.ok).toBe(false);
  });

  it("rejects a credit link that is not http(s), unknown keys and an empty alt", () => {
    const bad = (p: unknown) => validateRecord(recipesPack, { ...base, photo: p }).ok;
    expect(
      bad({ ...photo, credit: { author: "A", license: "CC0 1.0", source_url: "javascript:alert(1)" } }),
    ).toBe(false);
    expect(bad({ ...photo, width: 1200 })).toBe(false);
    expect(bad({ ...photo, alt: "  " })).toBe(false);
  });

  it("is optional and tells assistants not to set it", () => {
    expect(validateRecord(recipesPack, base).ok).toBe(true);
    const json = packJsonSchema(recipesPack.schema) as {
      required?: string[];
      properties: Record<string, { description?: string }>;
    };
    expect(json.required ?? []).not.toContain("photo");
    expect(json.properties.photo?.description).toMatch(/Never set, change or remove it/);
    expect(json.properties.photo?.description).toMatch(/a write that changes it is rejected/);
    expect(recipesPack.skill).toMatch(/\*\*photo\*\* is managed by the dashboard/);
    expect(recipesPack.skill).toMatch(/an update that omits it keeps the photo/);
  });
});

describe("recipes: cover", () => {
  it("still parses a legacy bundled path (stored before uploads) but never draws it", () => {
    const legacy = { ...base, photo: { src: "/recipe-photos/pad-thai.jpg", alt: "Pad thai" } };
    expect(validateRecord(recipesPack, legacy).ok).toBe(true);
    expect(coverPhoto(cover, legacy)).toBeUndefined();
  });

  it("shows a valid photo, and ignores one that does not parse", () => {
    expect(coverPhoto(cover, { ...base, photo })).toEqual(photo);
    expect(
      coverPhoto(cover, { ...base, photo: { src: "https://evil.test/x.jpg", alt: "x" } }),
    ).toBeUndefined();
    expect(coverPhoto(cover, { ...base, photo: `/media/${MEDIA_ID}` })).toBeUndefined();
    expect(coverPhoto(cover, base)).toBeUndefined();
    expect(coverPhoto(cover, fixtures.recipes[0] as Record<string, unknown>)?.src).toBe(
      "/media/0b9e5c1a-3f4d-4e8a-9c2b-7d6e5f4a3b21",
    );
  });

  // The demo recipes (packages/db/scripts/seed/demo-data.ts) and a few others: each kind of dish
  // gets its icon from the declarative rules, anything else the generic pot.
  it.each([
    ["Weeknight Pad Thai", "thai", ["weeknight", "noodles", "quick"], "noodles"],
    ["Pad Thai", "thai", [], "noodles"],
    ["Shakshuka", "middle eastern", ["brunch", "vegetarian", "one-pan"], "pan"],
    ["Slow-Cooked Beef Ragù", "italian", ["batch cooking", "weekend"], "bowl"],
    ["Muesli with Yoghurt and Berries", "swiss", ["breakfast", "no-cook", "quick"], "bowl"],
    ["Overnight Oats", undefined, ["breakfast", "no-cook"], "bowl"],
    ["Beef Pho", "vietnamese", ["soup", "weekend", "batch cooking"], "noodles"],
    ["Paella Valenciana", "spanish", ["weekend", "one-pan", "crowd-pleaser"], "pan"],
    ["Banana Bread", undefined, ["baking"], "cake"],
    ["Pork Katsu Curry", "japanese", ["comfort", "weekend"], "bowl"],
    ["Mushroom and Leek Risotto", "italian", ["vegetarian", "weeknight"], "bowl"],
    ["Chana Masala", "indian", ["vegan"], "bowl"],
    ["Greek Salad", "greek", ["no-cook", "summer", "quick"], "salad"],
    ["Pork Carnitas Tacos", "mexican", ["weekend", "slow-cooked"], "wrap"],
    ["Thai Green Curry", "thai", ["weeknight", "spicy"], "bowl"],
    ["Banana Blueberry Pancakes", "american", ["brunch", "weekend", "sweet"], "pan"],
    ["Kimchi Fried Rice", "korean", ["quick", "leftovers"], "pan"],
    ["Red Lentil Dal", "indian", ["vegan", "weeknight"], "bowl"],
    ["Miso-Glazed Salmon", "japanese", ["quick", "fish"], "fish"],
    ["Lemon Drizzle Cake", "british", ["baking", "afternoon tea"], "cake"],
    ["Roast Chicken", "british", ["sunday"], "dish"],
    ["Pancake Stack", undefined, [], "dish"], // "pancake" is not the word "pancakes"
    ["Spaghettini", "italian", [], "dish"], // whole words only: not "spaghetti"
  ])("%s → %s", (title, cuisine, tags, icon) => {
    const data: Record<string, unknown> = { title, tags, ...(cuisine ? { cuisine } : {}) };
    expect(coverIcon(cover, data)).toBe(icon);
  });

  it("a photo does not change the icon choice (it is simply not drawn)", () => {
    expect(coverIcon(cover, { title: "Greek Salad", tags: [], photo })).toBe("salad");
  });
});
