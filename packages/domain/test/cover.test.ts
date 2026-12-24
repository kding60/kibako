import { describe, expect, it } from "vitest";
import * as z from "zod";
import {
  type CoverSpec,
  coverIcon,
  coverPhoto,
  lintView,
  projectForCollection,
  resolveViewConfig,
  viewConfigSchema,
} from "../src/index.ts";
import { sampleSchema, sampleType, sampleView } from "./fixtures/sample-type.ts";

const photoSchema = sampleSchema.extend({
  photo: z.strictObject({ src: z.string(), alt: z.string() }).optional(),
});
const withCover = (cover: CoverSpec) => {
  const view = structuredClone(sampleView);
  view.collection.cards.cover = cover;
  return sampleType({ schema: photoSchema, view });
};
const lint = (cover: CoverSpec) =>
  lintView(photoSchema, withCover(cover).view).map((i) => [i.rule, i.path, i.message]);

const photo = { src: "app://vault/pad-thai.jpg", alt: "Pad thai" };

describe("cover photo_field and icon", () => {
  it("a cover with a photo field and icon rules lints clean", () => {
    expect(
      lint({
        field: "data.title",
        tint_field: "data.notes",
        photo_field: "data.photo",
        icon: { rules: [{ field: "data.tags", any_of: ["soup"], icon: "bowl" }], fallback: "dish" },
      }),
    ).toEqual([]);
  });

  it("photo_field must be a photo object; icon rule fields must exist and be strings or string lists", () => {
    expect(lint({ field: "data.title", photo_field: "data.notes" })).toEqual([
      [
        "field_type",
        "view/collection/cards/cover/photo_field",
        '"data.notes" must be an image for this view element',
      ],
    ]);
    expect(lint({ field: "data.title", photo_field: "data.macros" })[0]?.[0]).toBe("field_type");
    expect(
      lint({
        field: "data.title",
        icon: {
          rules: [
            { field: "data.nope", any_of: ["x"], icon: "bowl" },
            { field: "data.rating", any_of: ["5"], icon: "cake" },
          ],
          fallback: "dish",
        },
      }).map(([rule, path]) => [rule, path]),
    ).toEqual([
      ["field_ref", "view/collection/cards/cover/icon/rules/0/field"],
      ["field_type", "view/collection/cards/cover/icon/rules/1/field"],
    ]);
  });

  it("icon names are a closed set and rules need at least one term", () => {
    const parse = (icon: unknown) => {
      const view = structuredClone(sampleView) as unknown as { collection: { cards: { cover: unknown } } };
      view.collection.cards.cover = { field: "data.title", icon };
      return viewConfigSchema.safeParse(view).success;
    };
    expect(parse({ fallback: "dish" })).toBe(true);
    expect(parse({ fallback: "pizza" })).toBe(false);
    expect(parse({ rules: [{ field: "data.tags", any_of: [], icon: "bowl" }], fallback: "dish" })).toBe(
      false,
    );
    expect(parse({ rules: [{ field: "data.tags", any_of: ["x"], icon: "taco" }], fallback: "dish" })).toBe(
      false,
    );
    expect(parse({ rules: [] })).toBe(false); // fallback is required
  });

  it("coverIcon: first matching rule (value, list item, word or phrase; case and accents folded), else fallback", () => {
    const cover: CoverSpec = {
      field: "data.title",
      icon: {
        rules: [
          { field: "data.tags", any_of: ["Noodles"], icon: "noodles" },
          { field: "data.title", any_of: ["ragu", "pad thai"], icon: "bowl" },
          { field: "data.title", any_of: ["salad"], icon: "salad" },
        ],
        fallback: "dish",
      },
    };
    expect(coverIcon(cover, { title: "Anything", tags: ["quick", "NOODLES"] })).toBe("noodles");
    expect(coverIcon(cover, { title: "Slow-Cooked Beef Ragù", tags: [] })).toBe("bowl");
    expect(coverIcon(cover, { title: "Weeknight Pad Thai" })).toBe("bowl");
    expect(coverIcon(cover, { title: "Paddington Thai" })).toBe("dish");
    expect(coverIcon(cover, { title: "Saladin's stew" })).toBe("dish");
    expect(coverIcon(cover, { title: "Greek salad" })).toBe("salad");
    expect(coverIcon(cover, { title: 42 })).toBe("dish");
    expect(coverIcon({ field: "data.title" }, { title: "Greek salad" })).toBeUndefined();
  });

  it("coverPhoto reads only a valid photo from the configured field", () => {
    const cover: CoverSpec = { field: "data.title", photo_field: "data.photo" };
    expect(coverPhoto(cover, { photo })).toEqual(photo);
    expect(coverPhoto(cover, { photo: "pie.jpg" })).toBeUndefined();
    expect(coverPhoto(cover, { photo: { src: "pie.jpg" } })).toBeUndefined();
    expect(coverPhoto({ field: "data.title" }, { photo })).toBeUndefined();
  });

  it("a collection page keeps the photo and the icon rule fields (projectForCollection)", () => {
    const type = withCover({
      field: "data.title",
      photo_field: "data.photo",
      icon: { rules: [{ field: "data.notes", any_of: ["x"], icon: "bowl" }], fallback: "dish" },
    });
    const projected = projectForCollection(
      { title: "T", photo, notes: "x", events: [{ date: "2026-12-01" }] },
      type.view.collection,
    );
    expect(projected).toMatchObject({ photo, notes: "x" });
    expect(projected).not.toHaveProperty("events");
  });

  it("advanced settings can drop the photo or the icon (null deletes)", () => {
    const base = withCover({
      field: "data.title",
      photo_field: "data.photo",
      icon: { fallback: "dish" },
    }).view;
    const { view, errors } = resolveViewConfig(base, {
      collection: { cards: { cover: { photo_field: null, icon: null } } },
    });
    expect(errors).toEqual([]);
    expect(view.collection.cards?.cover).toEqual({ field: "data.title" });
  });
});
