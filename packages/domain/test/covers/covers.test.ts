// Covers (2026-12-11): strict matching, and the service that looks once after a save and keeps only
// a link to the provider's image. InMemory UoW, fake finder. No network.
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  type Actor,
  type CoverCandidate,
  type CoverFinder,
  type CoverQuery,
  CoverService,
  coverLookupKey,
  createCoverService,
  createPackRegistry,
  createServices,
  normalizeTitle,
  pickCover,
  type Result,
} from "../../src/index.ts";
import { fixedClock, InMemoryUnitOfWork, sequentialIds } from "../../src/testing/index.ts";
import { samplePack } from "../fixtures/sample-pack.ts";

const schema = z
  .object({
    title: z.string().trim().min(1).max(100),
    kind: z.enum(["book", "show", "game"]),
    creator: z.string().optional(),
    year: z.string().optional(),
  })
  .strict();
const shelf = samplePack({
  type: "shelf",
  displayName: "Shelf",
  captureMode: "auto",
  schema,
  coverLookup: {
    kindField: "kind",
    providers: { book: "openlibrary", show: "tvmaze" },
    titleField: "title",
    creatorField: "creator",
    yearField: "year",
  },
});

const user: Actor = { kind: "user", detail: "dashboard" };
const agent: Actor = { kind: "agent", detail: "claude-code" };
const ALICE = "user-alice";
const BOB = "user-bob";

const piranesi: CoverCandidate = {
  title: "Piranesi",
  year: 2020,
  creators: ["Susanna Clarke"],
  imageUrl: "https://covers.openlibrary.org/b/id/10519304-M.jpg",
  largeImageUrl: "https://covers.openlibrary.org/b/id/10519304-L.jpg",
  sourceUrl: "https://openlibrary.org/works/OL20898797W",
};

describe("pickCover: strict, a wrong cover is worse than none", () => {
  const q = (extra: Partial<CoverQuery> = {}): CoverQuery => ({
    provider: "openlibrary",
    title: "Piranesi",
    ...extra,
  });

  it("matches the exact title, ignoring case, accents, punctuation and a leading article", () => {
    expect(normalizeTitle("The Bear")).toBe("bear");
    expect(normalizeTitle("Shōgun")).toBe("shogun");
    expect(normalizeTitle("Tomorrow, and Tomorrow, and Tomorrow")).toBe("tomorrow and tomorrow and tomorrow");
    expect(pickCover(q({ title: "piranesi " }), [piranesi])).toBe(piranesi);
    expect(pickCover(q({ title: "Piranesi: A Novel" }), [piranesi])).toBeUndefined();
  });

  it("needs a year within one and a creator sharing a word, when both sides have them", () => {
    expect(pickCover(q({ year: 2021, creator: "Clarke" }), [piranesi])).toBe(piranesi);
    expect(pickCover(q({ year: 2004 }), [piranesi])).toBeUndefined();
    expect(pickCover(q({ creator: "Someone Else" }), [piranesi])).toBeUndefined();
  });

  it("gives up when several works share the title and nothing tells them apart", () => {
    const anime = { ...piranesi, title: "Mob Psycho 100", year: 2016, creators: undefined };
    const liveAction = { ...anime, year: 2018, imageUrl: "https://static.tvmaze.com/b.jpg" };
    const mob = { provider: "tvmaze" as const, title: "Mob Psycho 100" };
    expect(pickCover(mob, [anime, liveAction])).toBeUndefined();
    expect(pickCover({ ...mob, year: 2018 }, [anime, liveAction])).toBe(liveAction);
  });

  it("matches the record's other titles too", () => {
    const film = { ...piranesi, title: "Sen to Chihiro no Kamikakushi", creators: undefined };
    const query = {
      provider: "tvmaze" as const,
      title: "Spirited Away",
      otherTitles: ["Sen to Chihiro no Kamikakushi"],
    };
    expect(pickCover(query, [film])).toBe(film);
  });

  it("the creator is the same person: last name plus first name or initial, in any order", () => {
    const brian = { ...piranesi, title: "Dune", creators: ["Brian Herbert"] };
    const frank = { ...piranesi, title: "Dune", creators: ["Frank Herbert"] };
    const dune = { provider: "openlibrary" as const, title: "Dune" };
    expect(pickCover({ ...dune, creator: "Frank Herbert" }, [brian, frank])).toBe(frank);
    expect(pickCover({ ...dune, creator: "F. Herbert" }, [frank])).toBe(frank);
    const liu = { ...piranesi, title: "The Three-Body Problem", creators: ["Cixin Liu"] };
    const q = { provider: "openlibrary" as const, title: "The Three-Body Problem", creator: "Liu Cixin" };
    expect(pickCover(q, [liu])).toBe(liu);
  });

  it("a creator the provider cannot check settles no tie; a confirmed year beats an unknown one", () => {
    const uk = { ...piranesi, title: "The Office", year: 2001, creators: undefined };
    const us = { ...uk, year: 2005 };
    expect(
      pickCover({ provider: "tvmaze", title: "The Office", creator: "Greg Daniels" }, [uk, us]),
    ).toBeUndefined();
    const undated = { ...uk, title: "Shogun", year: undefined };
    const remake = { ...uk, title: "Shogun", year: 2024 };
    expect(pickCover({ provider: "tvmaze", title: "Shōgun", year: 2024 }, [undated, remake])).toBe(remake);
  });

  it("a title edited while a lookup runs looks again; the old title's late answer is dropped", async () => {
    const t = setup();
    const id = await create(t, { title: "Piranesi", kind: "book" });
    let finish: () => void = () => undefined;
    const slow = new Promise<void>((r) => {
      finish = r;
    });
    const search = t.finder.search.bind(t.finder);
    t.finder.search = async (q) => {
      if (q.title === "Piranesi") await slow;
      return search(q);
    };
    const first = t.covers.syncAfterWrite(ALICE, id);
    await new Promise((r) => setTimeout(r, 0));
    value(
      await t.services.records.upsert(ALICE, user, {
        id,
        packType: "shelf",
        data: { title: "Jonathan Strange" },
      }),
    );
    t.finder.results = [];
    expect(await t.covers.syncAfterWrite(ALICE, id)).toEqual({ kind: "looked_up", status: "none" });
    t.finder.results = [piranesi];
    finish();
    expect(await first).toEqual({ kind: "nothing" });
    expect(value(await t.covers.get(ALICE, id))).toBeNull();
  });

  it("a kind with no catalogue drops the cover; back to a book looks again", async () => {
    const t = setup();
    const id = await create(t, { title: "Piranesi", kind: "book" });
    await t.covers.syncAfterWrite(ALICE, id);
    value(await t.services.records.upsert(ALICE, user, { id, packType: "shelf", data: { kind: "game" } }));
    await t.covers.syncAfterWrite(ALICE, id);
    expect(value(await t.covers.get(ALICE, id))).toBeNull();
    value(await t.services.records.upsert(ALICE, user, { id, packType: "shelf", data: { kind: "book" } }));
    expect(await t.covers.syncAfterWrite(ALICE, id)).toEqual({ kind: "looked_up", status: "found" });
  });
});

describe("cover backfill", () => {
  it("looks up only records never looked up, for that person only", async () => {
    const t = setup();
    const strange = { ...piranesi, title: "Jonathan Strange", year: 2004 };
    const ladies = { ...piranesi, title: "The Ladies of Grace Adieu", year: 2006 };
    t.finder.results = [piranesi, strange, ladies];
    const done = await create(t, { title: "Piranesi", kind: "book" });
    await t.covers.syncAfterWrite(ALICE, done);
    const removed = await create(t, { title: "The Ladies of Grace Adieu", kind: "book" });
    value(await t.covers.remove(ALICE, user, removed));
    const fresh = await create(t, { title: "Jonathan Strange", kind: "book" });
    await create(t, { title: "Outer Wilds", kind: "game" });
    const bobs = await create(t, { title: "Piranesi", kind: "book" }, BOB);
    t.finder.calls = [];

    expect(await t.covers.syncMissing(ALICE)).toEqual({ checked: 1, found: 1, none: 0, failed: 0 });
    expect(t.finder.calls).toHaveLength(1);
    expect(value(await t.covers.get(ALICE, fresh))).not.toBeNull();
    expect(value(await t.covers.get(ALICE, removed))).toBeNull();
    expect(value(await t.covers.get(BOB, bobs))).toBeNull();
    expect(await t.covers.syncMissing(ALICE)).toEqual({ checked: 0, found: 0, none: 0, failed: 0 });
  });

  it("retries a provider that could not be reached at once, unlike a save", async () => {
    const t = setup();
    const id = await create(t, { title: "Piranesi", kind: "book" });
    t.finder.fail = true;
    expect(await t.covers.syncAfterWrite(ALICE, id)).toEqual({ kind: "looked_up", status: "failed" });
    t.finder.fail = false;
    expect(await t.covers.syncAfterWrite(ALICE, id)).toEqual({ kind: "nothing" });
    expect(await t.covers.syncMissing(ALICE)).toEqual({ checked: 1, found: 1, none: 0, failed: 0 });
  });

  it("does nothing when covers are off", async () => {
    const t = setup({ enabled: false });
    await create(t, { title: "Piranesi", kind: "book" });
    expect(await t.covers.syncMissing(ALICE)).toEqual({ checked: 0, found: 0, none: 0, failed: 0 });
    expect(t.finder.calls).toHaveLength(0);
  });
});

class FakeFinder implements CoverFinder {
  calls: CoverQuery[] = [];
  results: CoverCandidate[] = [piranesi];
  fail = false;
  async search(query: CoverQuery): Promise<CoverCandidate[]> {
    this.calls.push(query);
    if (this.fail) throw new Error("network");
    return this.results;
  }
}

function setup(opts: { enabled?: boolean } = {}) {
  const clock = fixedClock("2026-03-01T10:00:00.000Z");
  const uow = new InMemoryUnitOfWork({ clock, ids: sequentialIds("aa") });
  const packs = createPackRegistry([shelf]);
  const services = createServices({
    uow,
    packs,
    clock,
    ids: sequentialIds("bb"),
    appUrl: "https://app.test",
  });
  const finder = new FakeFinder();
  const covers = new CoverService({
    uow,
    packs,
    clock,
    finder,
    ...(opts.enabled === false ? { enabled: false } : {}),
  });
  return { clock, uow, packs, services, finder, covers };
}

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r.error)}`);
  return r.value;
}

async function create(t: ReturnType<typeof setup>, data: Record<string, unknown>, who = ALICE) {
  const res = value(await t.services.records.upsert(who, user, { packType: "shelf", data }));
  return res.recordId as string;
}

describe("CoverService", () => {
  it("looks up once, keeps only the provider's image link and credit, and shows it", async () => {
    const t = setup();
    const id = await create(t, { title: "Piranesi", kind: "book", creator: "Susanna Clarke", year: "2020" });
    expect(await t.covers.syncAfterWrite(ALICE, id)).toEqual({ kind: "looked_up", status: "found" });
    expect(t.finder.calls).toEqual([
      { provider: "openlibrary", title: "Piranesi", creator: "Susanna Clarke", year: 2020 },
    ]);
    expect(value(await t.covers.get(ALICE, id))).toEqual({
      imageUrl: piranesi.imageUrl,
      largeImageUrl: piranesi.largeImageUrl,
      sourceUrl: piranesi.sourceUrl,
      credit: "Open Library",
    });
    // A later save with the same title, creator and year does not ask again.
    expect(await t.covers.syncAfterWrite(ALICE, id)).toEqual({ kind: "nothing" });
    expect(t.finder.calls).toHaveLength(1);
  });

  it("asks again when the title, creator, year or kind changes", async () => {
    const t = setup();
    const id = await create(t, { title: "Piranesi", kind: "book" });
    await t.covers.syncAfterWrite(ALICE, id);
    value(await t.services.records.upsert(ALICE, user, { id, packType: "shelf", data: { year: "2020" } }));
    await t.covers.syncAfterWrite(ALICE, id);
    expect(t.finder.calls).toHaveLength(2);
  });

  it("never looks up a kind the pack does not map, and shows nothing for no match", async () => {
    const t = setup();
    const game = await create(t, { title: "Outer Wilds", kind: "game" });
    expect(await t.covers.syncAfterWrite(ALICE, game)).toEqual({ kind: "nothing" });
    t.finder.results = [];
    const book = await create(t, { title: "Unknown book", kind: "book" });
    expect(await t.covers.syncAfterWrite(ALICE, book)).toEqual({ kind: "looked_up", status: "none" });
    expect(value(await t.covers.get(ALICE, book))).toBeNull();
    expect(t.finder.calls).toHaveLength(1);
  });

  it("refuses an image that is not https on a provider's image host", async () => {
    const t = setup();
    t.finder.results = [{ ...piranesi, imageUrl: "https://evil.example/track.gif" }];
    const id = await create(t, { title: "Piranesi", kind: "book" });
    expect(await t.covers.syncAfterWrite(ALICE, id)).toEqual({ kind: "looked_up", status: "none" });
    expect(value(await t.covers.get(ALICE, id))).toBeNull();
  });

  it("a provider that cannot be reached is asked again on a later save, after a day", async () => {
    const t = setup();
    t.finder.fail = true;
    const id = await create(t, { title: "Piranesi", kind: "book" });
    expect(await t.covers.syncAfterWrite(ALICE, id)).toEqual({ kind: "looked_up", status: "failed" });
    t.finder.fail = false;
    expect(await t.covers.syncAfterWrite(ALICE, id)).toEqual({ kind: "nothing" });
    t.clock.advance(25 * 60 * 60 * 1000);
    expect(await t.covers.syncAfterWrite(ALICE, id)).toEqual({ kind: "looked_up", status: "found" });
  });

  it("Remove cover is the person's alone; a new title, creator or year looks again", async () => {
    const t = setup();
    const id = await create(t, { title: "Piranesi", kind: "book" });
    await t.covers.syncAfterWrite(ALICE, id);
    const refused = await t.covers.remove(ALICE, agent, id);
    expect(refused.ok).toBe(false);
    value(await t.covers.remove(ALICE, user, id));
    expect(value(await t.covers.get(ALICE, id))).toBeNull();
    value(
      await t.services.records.upsert(ALICE, user, {
        id,
        packType: "shelf",
        data: { year: "2020" },
      }),
    );
    expect(await t.covers.syncAfterWrite(ALICE, id)).toEqual({ kind: "looked_up", status: "found" });
    expect(t.finder.calls).toHaveLength(2);
  });

  it("removed stays removed for the same title, creator and year", async () => {
    const t = setup();
    const id = await create(t, { title: "Piranesi", kind: "book" });
    await t.covers.syncAfterWrite(ALICE, id);
    value(await t.covers.remove(ALICE, user, id));
    value(await t.services.records.upsert(ALICE, user, { id, packType: "shelf", data: { kind: "book" } }));
    expect(await t.covers.syncAfterWrite(ALICE, id)).toEqual({ kind: "nothing" });
    expect(t.finder.calls).toHaveLength(1);
  });

  it("covers are per tenant: another person's record shows nothing and is never looked up", async () => {
    const t = setup();
    const id = await create(t, { title: "Piranesi", kind: "book" });
    await t.covers.syncAfterWrite(ALICE, id);
    expect(value(await t.covers.listFor(BOB, [id])).size).toBe(0);
    expect(await t.covers.syncAfterWrite(BOB, id)).toEqual({ kind: "nothing" });
  });

  it("turned off: no lookup, no cover; read-only: shows stored covers but never looks up or removes", async () => {
    const off = setup({ enabled: false });
    const id = await create(off, { title: "Piranesi", kind: "book" });
    expect(await off.covers.syncAfterWrite(ALICE, id)).toEqual({ kind: "nothing" });
    expect(off.finder.calls).toHaveLength(0);

    const t = setup();
    const rid = await create(t, { title: "Piranesi", kind: "book" });
    await t.covers.syncAfterWrite(ALICE, rid);
    const demo = createCoverService({
      uow: t.uow,
      packs: t.packs,
      clock: t.clock,
      finder: t.finder,
      access: "read-only",
    });
    expect(value(await demo.get(ALICE, rid))?.credit).toBe("Open Library");
    expect((await demo.remove(ALICE, user, rid)).ok).toBe(false);
  });

  it("the lookup key folds case and spacing", () => {
    expect(coverLookupKey({ provider: "openlibrary", title: " PIRANESI" })).toBe(
      coverLookupKey({ provider: "openlibrary", title: "Piranesi" }),
    );
  });
});
