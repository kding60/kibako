// Links between records (2026-12-11): `related` in record data is the source of truth; the
// `record_links` index follows it in the same transaction on every write path.
import { beforeEach, describe, expect, it } from "vitest";
import { flattenSearchText, linkKeysOf, RELATED_FIELD } from "../../src/index.ts";
import { ALICE, agent, BOB, error, setup, snapshot, user, value } from "./setup.ts";

let t: ReturnType<typeof setup>;
beforeEach(() => {
  t = setup();
});

const create = async (title: string, extra: Record<string, unknown> = {}, actor = user) =>
  value(await t.records.upsert(ALICE, actor, { packType: "notes", data: { title, ...extra } })).recordId;

const links = (recordId: string) =>
  t.as(ALICE, async (r) => (await r.links.listFrom(recordId)).map((l) => l.toRecordId).sort());

/** The invariant: for every record, the index holds exactly the links its data names. */
async function expectIndexMatchesData(userId = ALICE) {
  const all = await t.as(userId, async (r) =>
    (await r.records.list({ packType: "notes", limit: 100 })).items.concat(
      (await r.records.list({ packType: "drafts", limit: 100 })).items,
    ),
  );
  for (const rec of all) {
    const stored = await t.as(userId, (r) => r.links.listFrom(rec.id));
    expect(stored.map((l) => `${l.path} ${l.toRecordId}`).sort(), `index of ${rec.id}`).toEqual(
      linkKeysOf(rec.data)
        .map((l) => `${l.path} ${l.toRecordId}`)
        .sort(),
    );
  }
}

describe("adding links", () => {
  it("an agent's create with links is saved directly (additive) and indexed; both pages see it", async () => {
    const sam = await create("Sam");
    const soup = await create("Soup", { related: [{ record_id: sam, note: "her recipe" }] }, agent);
    expect(await links(soup)).toEqual([sam]);

    const detail = value(await t.records.get(ALICE, soup));
    expect(detail.related).toEqual([
      { id: sam, packType: "notes", title: "Sam", status: "active", note: "her recipe" },
    ]);
    const samDetail = value(await t.records.get(ALICE, sam));
    expect(samDetail.linkedFrom).toEqual({
      items: [{ id: soup, packType: "notes", title: "Soup", note: "her recipe", linkedAt: expect.any(Date) }],
      truncated: false,
    });
    await expectIndexMatchesData();
  });

  it("an agent appending a link to an existing list is additive: saved directly", async () => {
    const [a, b] = [await create("A"), await create("B")];
    const soup = await create("Soup", { related: [{ record_id: a }] });
    const res = value(
      await t.records.upsert(ALICE, agent, {
        packType: "notes",
        id: soup,
        data: { related: [{ record_id: a }, { record_id: b }] },
      }),
    );
    expect(res.status).toBe("active");
    expect(await links(soup)).toEqual([a, b].sort());
    await expectIndexMatchesData();
  });

  it("refuses an unknown id, another tenant's record, a duplicate and the record itself, writing nothing", async () => {
    const soup = await create("Soup");
    const theirs = value(
      await t.records.upsert(BOB, user, { packType: "notes", data: { title: "Bob's" } }),
    ).recordId;
    const before = await snapshot(t.as, ALICE);
    const unknown = error(
      await t.records.upsert(ALICE, agent, {
        packType: "notes",
        data: { title: "New", related: [{ record_id: "00000000-0000-4000-8000-00000000ffff" }] },
      }),
    );
    expect(unknown).toMatchObject({
      code: "VALIDATION_FAILED",
      errors: [{ path: "/related/0/record_id", code: "unknown_record" }],
    });
    const foreign = error(
      await t.records.upsert(ALICE, agent, {
        packType: "notes",
        id: soup,
        data: { related: [{ record_id: theirs }] },
      }),
    );
    expect(foreign).toMatchObject({ errors: [{ code: "unknown_record" }] });
    const dup = error(
      await t.records.upsert(ALICE, user, {
        packType: "notes",
        data: { title: "Dup", related: [{ record_id: soup }, { record_id: soup }] },
      }),
    );
    expect(dup).toMatchObject({ errors: [{ path: "/related/1/record_id", code: "custom" }] });
    const self = error(await t.records.patchField(ALICE, user, soup, "data.related", [{ record_id: soup }]));
    expect(self).toMatchObject({ errors: [{ path: "/related/0/record_id", code: "self_link" }] });
    expect(await snapshot(t.as, ALICE)).toEqual(before);
  });

  it("refuses a new link to an archived record, but an existing one never blocks editing", async () => {
    const [sam, ann] = [await create("Sam"), await create("Ann")];
    const soup = await create("Soup", { related: [{ record_id: sam }] });
    value(await t.records.archive(ALICE, user, sam));
    value(await t.records.archive(ALICE, user, ann));
    // Editing another field keeps the link to the archived Sam.
    value(await t.records.upsert(ALICE, user, { packType: "notes", id: soup, data: { notes: "salty" } }));
    expect(await links(soup)).toEqual([sam]);
    expect(value(await t.records.get(ALICE, soup)).related).toMatchObject([{ id: sam, status: "archived" }]);
    const res = error(
      await t.records.upsert(ALICE, user, {
        packType: "notes",
        id: soup,
        data: { related: [{ record_id: sam }, { record_id: ann }] },
      }),
    );
    expect(res).toMatchObject({ errors: [{ path: "/related/1/record_id", code: "archived_record" }] });
  });

  it("a staged create is checked when staged and indexed only on approval", async () => {
    const sam = await create("Sam");
    const refused = error(
      await t.records.upsert(ALICE, agent, {
        packType: "drafts",
        data: { title: "Idea", related: [{ record_id: "00000000-0000-4000-8000-00000000ffff" }] },
      }),
    );
    expect(refused).toMatchObject({ errors: [{ code: "unknown_record" }] });
    const staged = value(
      await t.records.upsert(ALICE, agent, {
        packType: "drafts",
        data: { title: "Idea", related: [{ record_id: sam }] },
      }),
    );
    expect(staged.status).toBe("pending");
    expect(value(await t.records.get(ALICE, sam)).linkedFrom.items).toEqual([]);
    value(await t.pending.approve(ALICE, user, staged.pendingChangeId as string));
    expect(await links(staged.recordId)).toEqual([sam]);
    await expectIndexMatchesData();
  });
});

describe("removing links", () => {
  it("an agent removing a link is staged; the index changes only on approval", async () => {
    const [a, b] = [await create("A"), await create("B")];
    const soup = await create("Soup", { related: [{ record_id: a }, { record_id: b }] });
    const res = value(
      await t.records.upsert(ALICE, agent, {
        packType: "notes",
        id: soup,
        data: { related: [{ record_id: b }] },
      }),
    );
    expect(res.status).toBe("pending");
    expect(await links(soup)).toEqual([a, b].sort());
    value(await t.pending.approve(ALICE, user, res.pendingChangeId as string));
    expect(await links(soup)).toEqual([b]);
    await expectIndexMatchesData();
  });

  it("the person removes a link directly, and undo brings it back", async () => {
    const sam = await create("Sam");
    const soup = await create("Soup", { related: [{ record_id: sam }] });
    const removed = value(await t.records.patchField(ALICE, user, soup, "data.related", null));
    expect(removed.status).toBe("active");
    expect(await links(soup)).toEqual([]);
    expect(value(await t.records.get(ALICE, sam)).linkedFrom.items).toEqual([]);
    value(await t.history.revert(ALICE, user, { recordId: soup, revisionId: removed.revisionId as string }));
    expect(await links(soup)).toEqual([sam]);
    await expectIndexMatchesData();
  });
});

describe("history and status", () => {
  it("reverting the write that added a link removes it; redo adds it back", async () => {
    const sam = await create("Sam");
    const soup = await create("Soup");
    const added = value(
      await t.records.upsert(ALICE, agent, {
        packType: "notes",
        id: soup,
        data: { related: [{ record_id: sam }] },
      }),
    );
    const undo = value(
      await t.history.revert(ALICE, user, { recordId: soup, revisionId: added.revisionId as string }),
    );
    expect(await links(soup)).toEqual([]);
    value(await t.history.revert(ALICE, user, { recordId: soup, revisionId: undo.revisionId as string }));
    expect(await links(soup)).toEqual([sam]);
    await expectIndexMatchesData();
  });

  it("restoring a link to a record archived since is allowed (shown muted)", async () => {
    const sam = await create("Sam");
    const soup = await create("Soup", { related: [{ record_id: sam }] });
    const removed = value(await t.records.patchField(ALICE, user, soup, "data.related", null));
    value(await t.records.archive(ALICE, user, sam));
    value(await t.history.revert(ALICE, user, { recordId: soup, revisionId: removed.revisionId as string }));
    expect(await links(soup)).toEqual([sam]);
  });

  it("an archived record disappears from 'linked from' and comes back when restored", async () => {
    const sam = await create("Sam");
    const soup = await create("Soup", { related: [{ record_id: sam }] });
    value(await t.records.archive(ALICE, user, soup));
    expect(value(await t.records.get(ALICE, sam)).linkedFrom.items).toEqual([]);
    value(await t.records.restore(ALICE, user, soup));
    expect(value(await t.records.get(ALICE, sam)).linkedFrom.items.map((i) => i.id)).toEqual([soup]);
  });
});

describe("search and search text", () => {
  it("linkedTo finds the records linking to a record; a malformed id is a validation error", async () => {
    const sam = await create("Sam");
    const soup = await create("Soup", { related: [{ record_id: sam }] });
    await create("Bread");
    const hits = value(await t.records.search(ALICE, { linkedTo: sam }));
    expect(hits.records.map((h) => h.id)).toEqual([soup]);
    expect(error(await t.records.search(ALICE, { linkedTo: "sam" })).code).toBe("VALIDATION_FAILED");
  });

  it("search text keeps a link's note but not the record id", () => {
    const text = flattenSearchText({
      title: "Soup",
      [RELATED_FIELD]: [{ record_id: "00000000-0000-4000-8000-000000000001", note: "from Mum" }],
    });
    expect(text).toBe("Soup from Mum");
  });
});

describe("connections (collection pages)", () => {
  it("both directions, own links first, each record once, with the note; archived and unknown left out", async () => {
    const sam = await create("Sam");
    const gone = await create("Gone");
    const soup = await create("Soup", {
      related: [{ record_id: sam, note: "her recipe" }, { record_id: gone }],
    });
    const trip = await create("Trip", { related: [{ record_id: soup, note: "cook it there" }] });
    value(await t.records.archive(ALICE, user, gone));
    const alone = await create("Alone");

    const found = value(await t.records.connections(ALICE, [soup, sam, alone, gone, "nope"]));
    expect(found.get(soup)).toEqual([
      { id: sam, packType: "notes", title: "Sam", note: "her recipe" },
      { id: trip, packType: "notes", title: "Trip", note: "cook it there" },
    ]);
    expect(found.get(sam)).toEqual([{ id: soup, packType: "notes", title: "Soup", note: "her recipe" }]);
    expect(found.has(alone)).toBe(false);
    expect(found.has(trip)).toBe(false); // not asked for
  });

  it("two records linking to each other are one connection; another tenant sees nothing", async () => {
    const a = await create("A");
    const b = await create("B", { related: [{ record_id: a }] });
    value(
      await t.records.upsert(ALICE, user, {
        packType: "notes",
        id: a,
        data: { related: [{ record_id: b }] },
      }),
    );
    expect(value(await t.records.connections(ALICE, [a])).get(a)).toHaveLength(1);
    expect(value(await t.records.connections(BOB, [a, b])).size).toBe(0);
    expect(value(await t.records.connections(ALICE, [])).size).toBe(0);
  });
});
