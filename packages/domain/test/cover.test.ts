// Cover photo + icon (spec 01 "Change (2026-12-07): recipe photos"): schema, lint, evaluation, and
// the form's hidden fields.
import { describe, expect, it } from "vitest";
import {
  type CoverSpec,
  coverIcon,
  coverPhoto,
  lintPack,
  PHOTO_SRC_PATTERN,
  photoValueSchema,
  projectForCollection,
  readPhoto,
  resolveViewConfig,
  type ViewConfig,
  viewConfigSchema,
} from "../src/index.ts";
import { samplePack, sampleSchema, sampleView } from "./fixtures/sample-pack.ts";

const photoSchema = sampleSchema.extend({ photo: photoValueSchema.optional() });
const withCover = (cover: CoverSpec, form?: ViewConfig["form"]) => {
  const view = structuredClone(sampleView);
  if (!view.collection.cards) throw new Error("sample view has cards");
  view.collection.cards.cover = cover;
  if (form) view.form = form;
  return samplePack({ schema: photoSchema, view });
};
const lint = (cover: CoverSpec, form?: ViewConfig["form"]) =>
  lintPack(withCover(cover, form)).map((i) => [i.rule, i.path, i.message]);

const MEDIA_ID = "0a1b2c3d-0000-4000-8000-00000000abcd";
const photo = { src: `/media/${MEDIA_ID}`, alt: "Pad thai" };
const legacyPhoto = { src: "/recipe-photos/pad-thai.jpg", alt: "Pad thai" };

describe("photo values", () => {
  it("allow an uploaded /media/<uuid> and, inert, a legacy /recipe-photos/ path; nothing else", () => {
    expect(PHOTO_SRC_PATTERN.test(`/media/${MEDIA_ID}`)).toBe(true);
    expect(PHOTO_SRC_PATTERN.test("/recipe-photos/pad-thai.jpg")).toBe(true);
    expect(PHOTO_SRC_PATTERN.test("/recipe-photos/a.webp")).toBe(true);
    for (const bad of [
      "https://x.test/a.jpg",
      "//x.test/a.jpg",
      "/recipe-photos/../a.jpg",
      "/recipe-photos/a/b.jpg",
      "/recipe-photos/a.jpg#x",
      "/recipe-photos/a-.jpg",
      "/recipe-photos/a.gif",
      " /recipe-photos/a.jpg",
      `/media/${MEDIA_ID.toUpperCase()}`,
      `/media/${MEDIA_ID}?size=l`,
      `/media/${MEDIA_ID}/x`,
      "/media/../etc/passwd",
      `https://x.test/media/${MEDIA_ID}`,
      "/media/not-a-uuid",
    ]) {
      expect(PHOTO_SRC_PATTERN.test(bad), bad).toBe(false);
    }
  });

  it("readPhoto never throws and returns only a parsed value", () => {
    expect(readPhoto(photo)).toEqual(photo);
    for (const bad of [
      undefined,
      null,
      "x",
      3,
      [],
      { src: "/recipe-photos/a.jpg" },
      { ...photo, extra: 1 },
    ]) {
      expect(readPhoto(bad)).toBeUndefined();
    }
  });
});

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
        '"data.notes" must be a photo object ({ src, alt }) for this view element',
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
    // Legacy bundled paths still parse as stored values but are no longer rendered (spec 07 D9).
    expect(readPhoto(legacyPhoto)).toEqual(legacyPhoto);
    expect(coverPhoto(cover, { photo: legacyPhoto })).toBeUndefined();
    expect(coverPhoto(cover, { photo: { src: "https://x.test/a.jpg", alt: "x" } })).toBeUndefined();
    expect(coverPhoto({ field: "data.title" }, { photo })).toBeUndefined();
  });

  it("a collection page keeps the photo and the icon rule fields (projectForCollection)", () => {
    const pack = withCover({
      field: "data.title",
      photo_field: "data.photo",
      icon: { rules: [{ field: "data.notes", any_of: ["x"], icon: "bowl" }], fallback: "dish" },
    });
    const projected = projectForCollection(
      { title: "T", photo, notes: "x", url: "https://x.test" },
      pack.view.collection,
    );
    expect(projected).toMatchObject({ photo, notes: "x" });
    expect(projected).not.toHaveProperty("url");
  });

  it("a user override can drop the photo or the icon (null deletes)", () => {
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

describe("form.hidden", () => {
  const sections = [{ title: "Basics", fields: ["data.title"], essential: true }];

  it("hides optional top-level fields; refs resolve", () => {
    expect(lint({ field: "data.title" }, { sections, hidden: ["data.photo"] })).toEqual([]);
    expect(lint({ field: "data.title" }, { sections, hidden: ["data.nope"] })).toEqual([
      ["field_ref", "view/form/hidden/0", '"data.nope" does not exist in the pack schema'],
    ]);
  });

  it("a required field cannot be hidden; a field is either in a section or hidden; top-level only", () => {
    expect(
      lint(
        { field: "data.title" },
        { sections: [{ title: "A", fields: ["data.notes"] }], hidden: ["data.title"] },
      ),
    ).toEqual([["form", "view/form/hidden/0", 'required field "title" cannot be hidden from the forms']]);
    expect(lint({ field: "data.title" }, { sections, hidden: ["data.title"] })).toContainEqual([
      "view_schema",
      "view/form/hidden/0",
      '"data.title" is both in a form section and hidden',
    ]);
    expect(lint({ field: "data.title" }, { sections, hidden: ["data.macros.calories"] })).toContainEqual([
      "view_schema",
      "view/form/hidden/0",
      'hidden form fields are top-level keys ("data.x"), got "data.macros.calories"',
    ]);
  });
});
