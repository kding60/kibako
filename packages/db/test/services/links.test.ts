/**
 * Links between records on Postgres (2026-12-11): real packs, DrizzleUnitOfWork (PGlite as app_user +
 * RLS). Cross-pack links, the index following the data, another tenant's id refused like an unknown one.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../../src/testing/index.ts";
import { agent, error, makeServices, user, value } from "./helpers.ts";

let t: TestDb;
let s: ReturnType<typeof makeServices>;
let alice: string;
let bob: string;

beforeAll(async () => {
  t = await createTestDb();
  s = makeServices(t.uow);
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
  alice = await t.seedUser();
  bob = await t.seedUser();
});

describe("links between records (Postgres)", () => {
  it("a recipe links to a person; the person's page lists it; search finds it; undo unlinks", async () => {
    const mum = value(
      await s.records.upsert(alice, agent, { packType: "relationships", data: { name: "Mum" } }),
    ).recordId;
    const soup = value(
      await s.records.upsert(alice, user, {
        packType: "recipes",
        data: {
          title: "Leek soup",
          ingredients: [{ item: "leeks" }],
          instructions: ["Cook."],
          related: [{ record_id: mum, note: "her winter soup" }],
        },
      }),
    );
    const mumPage = value(await s.records.get(alice, mum));
    expect(mumPage.linkedFrom.items).toMatchObject([
      { id: soup.recordId, packType: "recipes", title: "Leek soup", note: "her winter soup" },
    ]);
    expect(value(await s.records.get(alice, soup.recordId)).related).toMatchObject([
      { id: mum, packType: "relationships", title: "Mum", status: "active" },
    ]);
    const hits = value(await s.records.search(alice, { linkedTo: mum }));
    expect(hits.records.map((h) => h.id)).toEqual([soup.recordId]);

    value(
      await s.history.revert(alice, user, { recordId: soup.recordId, revisionId: soup.revisionId as string }),
    );
    expect(value(await s.records.get(alice, mum)).linkedFrom.items).toEqual([]);
  });

  it("another tenant's record id is refused exactly like an unknown one", async () => {
    const theirs = value(
      await s.records.upsert(bob, user, { packType: "relationships", data: { name: "Bob's friend" } }),
    ).recordId;
    const res = error(
      await s.records.upsert(alice, agent, {
        packType: "relationships",
        data: { name: "Ann", related: [{ record_id: theirs }] },
      }),
    );
    expect(res).toMatchObject({
      code: "VALIDATION_FAILED",
      errors: [{ path: "/related/0/record_id", code: "unknown_record" }],
    });
  });
});
