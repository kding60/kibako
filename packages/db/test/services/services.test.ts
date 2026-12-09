/**
 * Service integration (spec 06 test pyramid): real domain services + DrizzleUnitOfWork on PGlite,
 * every tenant transaction under `SET LOCAL ROLE app_user` with RLS, and the real defaultPacks.
 */
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, rowsOf, type TestDb } from "../../src/testing/index.ts";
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

interface Scenario {
  packType: "relationships" | "recipes";
  create: Record<string, unknown>;
  additive: Record<string, unknown>;
  destructive: Record<string, unknown>;
  titleField: string;
}

const scenarios: Scenario[] = [
  {
    packType: "relationships",
    titleField: "name",
    create: { name: "Sarah Jenkins", company: "Acme", interests: ["jazz"] },
    additive: {
      interests: ["jazz", "bouldering"],
      touchpoints: [{ date: "2026-11-20", summary: "Lunch", channel: "in_person" }],
    },
    destructive: { company: "Globex" },
  },
  {
    packType: "recipes",
    titleField: "title",
    create: {
      title: "Weeknight Pad Thai",
      ingredients: [{ item: "rice noodles", quantity: 200, unit: "g" }],
      instructions: ["Soak the noodles."],
    },
    additive: { tags: ["thai", "quick"], rating: 5 },
    destructive: { instructions: ["Soak the noodles.", "Stir-fry everything."], rating: 4 },
  },
];

describe.each(scenarios)("full scenario: $packType", (sc) => {
  it("create → additive update → destructive staged → approve → undo → redo → archive staged → approve → restore", async () => {
    const data = () => t.uow.forTenant(alice, (r) => r.records.findById(recordId)).then((x) => x?.data);

    // 1. create (relationships: auto; recipes: suggest → staged, approved with the pre-allocated id)
    const created = value(await s.records.upsert(alice, agent, { packType: sc.packType, data: sc.create }));
    const recordId = created.recordId;
    if (sc.packType === "recipes") {
      expect(created.status).toBe("pending");
      expect(error(await s.records.get(alice, recordId))).toMatchObject({
        code: "NOT_FOUND",
        pendingChanges: [{ id: created.pendingChangeId, operation: "create" }],
      });
      const approved = value(await s.pending.approve(alice, user, created.pendingChangeId as string));
      expect(approved.recordId).toBe(recordId);
      // From here on the user lets this pack auto-apply, so the destructive guardrail is what stages.
      value(await s.packSettings.update(alice, "recipes", { captureMode: "auto" }));
    } else {
      expect(created).toMatchObject({ status: "active", revisionId: expect.any(String) });
    }
    const afterCreate = await data();
    expect(afterCreate).toMatchObject(sc.create);

    // 2. additive update → applied
    const add = value(
      await s.records.upsert(alice, agent, { packType: sc.packType, id: recordId, data: sc.additive }),
    );
    expect(add).toMatchObject({ status: "active", revisionId: expect.any(String) });
    expect(add.changedFields).toEqual(Object.keys(sc.additive).sort());
    const afterAdditive = await data();
    expect(afterAdditive).toMatchObject(sc.additive);

    // 3. destructive update → staged; record unchanged until approved
    const des = value(
      await s.records.upsert(alice, agent, { packType: sc.packType, id: recordId, data: sc.destructive }),
    );
    expect(des.status).toBe("pending");
    expect(await data()).toEqual(afterAdditive);
    const detail = value(await s.records.get(alice, recordId));
    expect(detail.pendingChanges.map((p) => [p.id, p.reason])).toEqual([
      [des.pendingChangeId, "non_additive_update"],
    ]);
    const inbox = value(await s.pending.list(alice, { status: "pending" }));
    expect(inbox.items[0]?.diff.map((d) => d.path)).toEqual(
      Object.keys(sc.destructive)
        .sort()
        .map((k) => `/${k}`),
    );
    const approved = value(await s.pending.approve(alice, user, des.pendingChangeId as string));
    expect(approved.revisionId).toEqual(expect.any(String));
    const afterDestructive = await data();
    expect(afterDestructive).toMatchObject(sc.destructive);

    // 4. undo exactly that write (as the agent, via revert_record semantics)
    const undo = value(await s.history.revert(alice, agent, { recordId, revisionId: approved.revisionId }));
    expect(undo.revertedRevisionId).toBe(approved.revisionId);
    expect(await data()).toEqual(afterAdditive);

    // 5. redo = revert the revert (default target: latest by seq)
    const redo = value(await s.history.revert(alice, user, { recordId }));
    expect(redo.revertedRevisionId).toBe(undo.revisionId);
    expect(await data()).toEqual(afterDestructive);

    // 6. agent archive → staged → approve
    const arch = value(await s.records.archive(alice, agent, recordId));
    expect(arch.status).toBe("pending");
    value(await s.pending.approve(alice, user, arch.pendingChangeId as string));
    expect(value(await s.records.get(alice, recordId)).status).toBe("archived");
    expect(value(await s.records.search(alice, { packType: sc.packType })).records).toEqual([]);

    // 7. user restore
    value(await s.records.restore(alice, user, recordId));
    const final = value(await s.records.get(alice, recordId));
    expect(final.status).toBe("active");
    expect(final.title).toBe(sc.create[sc.titleField]);
    expect(final.data).toEqual(afterDestructive);

    const history = value(await s.history.list(alice, recordId));
    expect(history.items.map((r) => r.operation)).toEqual([
      "restore",
      "archive",
      "revert",
      "revert",
      "update",
      "update",
      "create",
    ]);
    expect(history.items.find((r) => r.id === approved.revisionId)).toMatchObject({
      actor: "agent",
      actorDetail: "claude-code",
    });
    expect(final.recentRevisions.map((r) => r.operation)).toEqual([
      "restore",
      "archive",
      "revert",
      "revert",
      "update",
    ]);
    expect(
      value(await s.records.search(alice, { query: String(sc.create[sc.titleField]).split(" ")[0] })).records,
    ).toHaveLength(1);
  });
});

describe("tenant isolation through the services", () => {
  it("B cannot get / update / archive / restore / revert / list history of A's record, nor approve/reject A's pending changes", async () => {
    const rec = value(
      await s.records.upsert(alice, agent, { packType: "relationships", data: { name: "Secret Sam" } }),
    );
    const staged = value(
      await s.records.upsert(alice, agent, {
        packType: "relationships",
        id: rec.recordId,
        data: { name: "Sam" },
      }),
    );
    expect(staged.status).toBe("pending");
    const id = rec.recordId;
    const nf = { code: "NOT_FOUND", id };
    expect(error(await s.records.get(bob, id))).toEqual(nf);
    expect(
      error(await s.records.upsert(bob, user, { packType: "relationships", id, data: { name: "X" } })),
    ).toEqual(nf);
    expect(error(await s.records.patchField(bob, user, id, "data.name", "X"))).toEqual(nf);
    expect(error(await s.records.archive(bob, user, id))).toEqual(nf);
    expect(error(await s.records.restore(bob, user, id))).toEqual(nf);
    expect(error(await s.history.revert(bob, user, { recordId: id }))).toEqual(nf);
    expect(error(await s.history.list(bob, id))).toEqual(nf);
    const pid = staged.pendingChangeId as string;
    expect(error(await s.pending.approve(bob, user, pid))).toEqual({ code: "NOT_FOUND", id: pid });
    expect(error(await s.pending.reject(bob, pid))).toEqual({ code: "NOT_FOUND", id: pid });
    expect(value(await s.pending.list(bob)).items).toEqual([]);
    expect(value(await s.records.search(bob, { query: "secret" })).records).toEqual([]);
    expect(value(await s.history.recentActivity(bob)).items).toEqual([]);
    // B reverting with A's revision id on B's own record → NOT_FOUND
    const bobs = value(
      await s.records.upsert(bob, user, { packType: "relationships", data: { name: "Bob" } }),
    );
    expect(
      error(await s.history.revert(bob, user, { recordId: bobs.recordId, revisionId: rec.revisionId })),
    ).toEqual({ code: "NOT_FOUND", id: rec.revisionId });
    // A's data is untouched.
    const a = value(await s.records.get(alice, id));
    expect(a).toMatchObject({ status: "active", data: { name: "Secret Sam" } });
    expect(a.pendingChanges.map((p) => p.status)).toEqual(["pending"]);
    expect(a.recentRevisions).toHaveLength(1);
  });

  it("dedup only sees the tenant's own records", async () => {
    value(await s.records.upsert(alice, agent, { packType: "relationships", data: { name: "Tom" } }));
    expect(
      value(await s.records.upsert(bob, agent, { packType: "relationships", data: { name: "tom" } })).status,
    ).toBe("active");
    expect(
      error(await s.records.upsert(alice, agent, { packType: "relationships", data: { name: " TOM " } }))
        .code,
    ).toBe("DUPLICATE_CANDIDATE");
  });
});

describe("pending approval edge cases (Postgres)", () => {
  it("double approve → INVALID_STATE; the record is created once with the pre-allocated id", async () => {
    const staged = value(
      await s.records.upsert(alice, agent, {
        packType: "recipes",
        data: { title: "Soup", ingredients: [{ item: "water" }], instructions: ["Boil."] },
      }),
    );
    const pid = staged.pendingChangeId as string;
    const first = value(await s.pending.approve(alice, user, pid));
    expect(first.recordId).toBe(staged.recordId);
    expect(error(await s.pending.approve(alice, user, pid))).toMatchObject({ code: "INVALID_STATE" });
    expect(error(await s.pending.reject(alice, pid)).code).toBe("INVALID_STATE");
    const got = value(await s.records.get(alice, staged.recordId));
    expect(got.id).toBe(staged.recordId);
    expect(got.recentRevisions.map((r) => r.operation)).toEqual(["create"]);
  });

  it("concurrent double approve: exactly one wins, the other is INVALID_STATE (or serialized identically)", async () => {
    const staged = value(
      await s.records.upsert(alice, agent, {
        packType: "recipes",
        data: { title: "Stew", ingredients: [{ item: "beans" }], instructions: ["Simmer."] },
      }),
    );
    const pid = staged.pendingChangeId as string;
    const results = await Promise.all([
      s.pending.approve(alice, user, pid),
      s.pending.approve(alice, user, pid),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({ ok: false, error: { code: "INVALID_STATE" } });
  });

  async function rawPending(userId: string, recordId: string, operation: "create" | "update") {
    const res = await t.ownerDb.execute(sql`
      insert into pending_changes (user_id, pack_type, record_id, operation, payload, schema_version, reason, actor_detail)
      values (${userId}, 'relationships', ${recordId}, ${operation},
              ${JSON.stringify({ name: "Overwritten" })}::jsonb, 1, 'capture_mode_suggest', 'evil')
      returning id`);
    const row = rowsOf<{ id: string }>(res)[0];
    if (!row) throw new Error("insert failed");
    return row.id;
  }

  it("a pending create in A's table pointing at B's record id cannot overwrite or leak B's record", async () => {
    const bobs = value(
      await s.records.upsert(bob, user, { packType: "relationships", data: { name: "Bob" } }),
    );
    const pid = await rawPending(alice, bobs.recordId, "create");
    const e = error(await s.pending.approve(alice, user, pid));
    expect(e).toEqual({ code: "CONFLICT", message: "Record id is not available", pendingStatus: "pending" });
    // Rolled back: A's change is still pending, A has no record/revision, B is untouched.
    const inbox = value(await s.pending.list(alice, {}));
    expect(inbox.items.map((p) => [p.id, p.status, p.currentData])).toEqual([[pid, "pending", null]]);
    expect(value(await s.history.recentActivity(alice)).items).toEqual([]);
    expect(error(await s.records.get(alice, bobs.recordId)).code).toBe("NOT_FOUND");
    const b = value(await s.records.get(bob, bobs.recordId));
    expect(b.data).toEqual({
      name: "Bob",
      emails: [],
      links: [],
      dietary_restrictions: [],
      interests: [],
      gift_ideas: [],
      touchpoints: [],
      follow_ups: [],
    });
    expect(b.recentRevisions).toHaveLength(1);
  });

  it("a pending update in A's table pointing at B's record id → NOT_FOUND, marked failed, B untouched", async () => {
    const bobs = value(
      await s.records.upsert(bob, user, { packType: "relationships", data: { name: "Bob" } }),
    );
    const pid = await rawPending(alice, bobs.recordId, "update");
    // The enriched inbox does not leak B's data either.
    expect(value(await s.pending.list(alice, {})).items[0]).toMatchObject({
      currentData: null,
      proposedData: null,
    });
    expect(error(await s.pending.approve(alice, user, pid))).toEqual({
      code: "NOT_FOUND",
      id: bobs.recordId,
      pendingStatus: "failed",
    });
    expect(value(await s.pending.list(alice, {})).items[0]?.status).toBe("failed");
    expect(value(await s.records.get(bob, bobs.recordId)).data.name).toBe("Bob");
  });
});

describe("lost-update protection", () => {
  it("two concurrent agent updates of one record both land; the second revision builds on the first", async () => {
    const rec = value(
      await s.records.upsert(alice, agent, {
        packType: "relationships",
        data: { name: "Ann", interests: [] },
      }),
    );
    const [a, b] = await Promise.all([
      s.records.upsert(alice, agent, {
        packType: "relationships",
        id: rec.recordId,
        data: { company: "Acme" },
      }),
      s.records.upsert(alice, agent, {
        packType: "relationships",
        id: rec.recordId,
        data: { location: "Lisbon" },
      }),
    ]);
    expect(value(a).status).toBe("active");
    expect(value(b).status).toBe("active");
    const final = value(await s.records.get(alice, rec.recordId));
    expect(final.data).toMatchObject({ name: "Ann", company: "Acme", location: "Lisbon" });
    const revs = await t.uow.forTenant(alice, (r) => r.revisions.listForRecord(rec.recordId));
    const [second, first] = revs;
    expect(revs.map((r) => r.operation)).toEqual(["update", "update", "create"]);
    expect(second?.previousData).toEqual(first?.newData);
  });
});

describe("keyword fields round-trip (recipes cuisine / tags)", () => {
  const recipe = {
    title: "Weeknight Pad Thai",
    cuisine: "Thai",
    tags: ["Weeknight", "quick"],
    ingredients: [{ item: "rice noodles", quantity: 200, unit: "g" }],
    instructions: ["Soak the noodles."],
  };
  const revisionCount = (recordId: string) =>
    t.uow.forTenant(alice, (r) => r.revisions.countForRecord(recordId));
  const stored = (recordId: string) =>
    t.uow.forTenant(alice, (r) => r.records.findById(recordId)).then((x) => x?.data);

  it("any casing is stored lowercase; re-sending the same value in another casing writes no revision", async () => {
    const created = value(await s.records.upsert(alice, user, { packType: "recipes", data: recipe }));
    expect(await stored(created.recordId)).toMatchObject({ cuisine: "thai", tags: ["weeknight", "quick"] });
    expect(await revisionCount(created.recordId)).toBe(1);

    // What the dashboard form would send if someone retyped the value as it is displayed.
    const same = value(
      await s.records.upsert(alice, user, {
        packType: "recipes",
        id: created.recordId,
        data: { cuisine: "Thai", tags: ["Weeknight", "Quick"] },
      }),
    );
    expect(same.changedFields).toEqual([]);
    expect(same.revisionId).toBeUndefined();
    expect(await revisionCount(created.recordId)).toBe(1);

    // A real change still lands, normalised.
    const changed = value(
      await s.records.upsert(alice, user, {
        packType: "recipes",
        id: created.recordId,
        data: { cuisine: "Lao" },
      }),
    );
    expect(changed.changedFields).toEqual(["cuisine"]);
    expect(await stored(created.recordId)).toMatchObject({ cuisine: "lao" });
    expect(await revisionCount(created.recordId)).toBe(2);
  });

  it("an agent adding a tag in mixed case is still an additive update (applied, not staged)", async () => {
    const created = value(await s.records.upsert(alice, user, { packType: "recipes", data: recipe }));
    value(await s.packSettings.update(alice, "recipes", { captureMode: "auto" }));
    const res = value(
      await s.records.upsert(alice, agent, {
        packType: "recipes",
        id: created.recordId,
        data: { tags: ["weeknight", "quick", "Noodles"] },
      }),
    );
    expect(res.status).toBe("active");
    expect(await stored(created.recordId)).toMatchObject({ tags: ["weeknight", "quick", "noodles"] });
  });
});

describe("follow-ups under the write policy (Relationships, auto; 2026-12-07)", () => {
  it("appending a follow-up applies; an agent marking one done is staged; the user ticking it applies", async () => {
    const first = { what: "Send her the deck", due: "2026-12-11", created: "2026-12-07" };
    const created = value(
      await s.records.upsert(alice, agent, {
        packType: "relationships",
        data: { name: "Sarah Jenkins", follow_ups: [first] },
      }),
    );
    expect(created.status).toBe("active");
    const id = created.recordId;
    const stored = () =>
      t.uow
        .forTenant(alice, (r) => r.records.findById(id))
        .then((x) => x?.data.follow_ups as Record<string, unknown>[] | undefined);
    expect(await stored()).toEqual([{ ...first, done: false }]);

    // Existing items re-sent as stored (without `done`: the default fills it) plus a new one → additive.
    const second = { what: "Intro him to Dev", created: "2026-12-07" };
    const add = value(
      await s.records.upsert(alice, agent, {
        packType: "relationships",
        id,
        data: { follow_ups: [first, second] },
      }),
    );
    expect(add).toMatchObject({ status: "active", changedFields: ["follow_ups"] });
    expect(await stored()).toEqual([
      { ...first, done: false },
      { ...second, done: false },
    ]);

    // The agent marks the first one done: it changes an existing item → staged for review.
    const done = value(
      await s.records.upsert(alice, agent, {
        packType: "relationships",
        id,
        data: { follow_ups: [{ ...first, done: true }, second] },
      }),
    );
    expect(done.status).toBe("pending");
    expect(value(await s.records.get(alice, id)).pendingChanges.map((p) => p.reason)).toEqual([
      "non_additive_update",
    ]);
    expect((await stored())?.[0]).toMatchObject({ done: false });

    // The person ticks it off in the dashboard: user writes are always direct.
    const tick = value(
      await s.records.upsert(alice, user, {
        packType: "relationships",
        id,
        data: {
          follow_ups: [
            { ...first, done: true },
            { ...second, done: false },
          ],
        },
      }),
    );
    expect(tick.status).toBe("active");
    expect((await stored())?.[0]).toMatchObject({ done: true });
  });
});

describe("RecordService.listActive (2026-12-07)", () => {
  it("returns every active record of the pack beyond one page, upcast, and only the caller's", async () => {
    await t.uow.forTenant(alice, async (r) => {
      for (let i = 0; i < 120; i++) {
        const rec = await r.records.insert({
          packType: "relationships",
          schemaVersion: 1,
          data: { name: `Person ${i}` },
          searchText: `person ${i}`,
        });
        if (i === 0) await r.records.update(rec.id, { status: "archived" });
      }
    });
    await t.uow.forTenant(bob, (r) =>
      r.records.insert({
        packType: "relationships",
        schemaVersion: 1,
        data: { name: "Bob's" },
        searchText: "",
      }),
    );
    const res = value(await s.records.listActive(alice, "relationships"));
    expect(res.truncated).toBe(false);
    expect(res.items).toHaveLength(119);
    expect(res.items.some((x) => x.data.name === "Bob's")).toBe(false);
    expect(res.items.every((x) => x.status === "active" && x.title.startsWith("Person "))).toBe(true);
    expect(value(await s.records.listActive(bob, "relationships")).items.map((x) => x.title)).toEqual([
      "Bob's",
    ]);
    expect(error(await s.records.listActive(alice, "nope")).code).toBe("UNKNOWN_PACK");
  });
});
