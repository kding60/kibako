/**
 * Guardrails on Postgres (M3 review fixes): agent reverts never auto-destroy, only users approve,
 * long actor details, the stale-undo guard, disabled packs and user capture-mode overrides —
 * real services on DrizzleUnitOfWork (PGlite as app_user + RLS) with the real defaultPacks.
 */
import type { Actor } from "@core/domain";
import { FAKE_JPEG } from "@core/domain/testing";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../../src/testing/index.ts";
import { agent, error, makeMedia, makeServices, user, value } from "./helpers.ts";

let t: TestDb;
let s: ReturnType<typeof makeServices>;
let alice: string;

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
});

const person = (data: Record<string, unknown> = { name: "Sarah Jenkins", company: "Acme" }) =>
  s.records.upsert(alice, agent, { packType: "relationships", data }).then(value);
const userEdit = (id: string, data: Record<string, unknown>) =>
  s.records.upsert(alice, user, { packType: "relationships", id, data }).then(value);
const get = (id: string) => s.records.get(alice, id).then(value);

describe("agent reverts (Postgres)", () => {
  it("revert of a create → pending archive (agent_archive); the record stays active until the user approves", async () => {
    const rec = await person();
    const res = value(
      await s.history.revert(alice, agent, { recordId: rec.recordId, revisionId: rec.revisionId }),
    );
    expect(res).toMatchObject({ status: "pending", pendingChangeId: expect.any(String) });
    expect(res.revisionId).toBeUndefined();
    const detail = await get(rec.recordId);
    expect(detail.status).toBe("active");
    expect(detail.pendingChanges.map((p) => [p.id, p.operation, p.reason])).toEqual([
      [res.pendingChangeId, "archive", "agent_archive"],
    ]);
    expect(detail.recentRevisions.map((r) => r.operation)).toEqual(["create"]);
    value(await s.pending.approve(alice, user, res.pendingChangeId as string));
    expect((await get(rec.recordId)).status).toBe("archived");
  });

  it("discardNewer → pending update (merge patch); user approval yields exactly the target data", async () => {
    const rec = await person({ name: "Sarah Jenkins", company: "Acme", interests: ["jazz"] });
    const first = await userEdit(rec.recordId, { company: "Globex", location: "Lisbon" });
    const before = (await s.history.list(alice, rec.recordId).then(value)).items.find(
      (r) => r.id === first.revisionId,
    )?.previousData;
    await userEdit(rec.recordId, { interests: ["jazz", "chess"], location: null });
    const current = (await get(rec.recordId)).data;

    const res = value(
      await s.history.revert(alice, agent, {
        recordId: rec.recordId,
        revisionId: first.revisionId,
        discardNewer: true,
      }),
    );
    expect(res.status).toBe("pending");
    expect((await get(rec.recordId)).data).toEqual(current);
    const [p] = (await get(rec.recordId)).pendingChanges;
    expect(p).toMatchObject({
      id: res.pendingChangeId,
      operation: "update",
      reason: "non_additive_update",
      payload: { company: "Acme", interests: ["jazz"] },
    });
    value(await s.pending.approve(alice, user, res.pendingChangeId as string));
    expect((await get(rec.recordId)).data).toEqual(before);
  });

  it("an agent cannot approve (FORBIDDEN, change stays pending); resolve (app-only tool) can", async () => {
    const staged = value(
      await s.records.upsert(alice, agent, {
        packType: "recipes",
        data: { title: "Soup", ingredients: [{ item: "water" }], instructions: ["Boil."] },
      }),
    );
    const pid = staged.pendingChangeId as string;
    expect(error(await s.pending.approve(alice, agent, pid)).code).toBe("FORBIDDEN");
    expect(error(await s.pending.approveAll(alice, agent)).code).toBe("FORBIDDEN");
    expect(value(await s.pending.list(alice, { status: "pending" })).items.map((p) => p.id)).toEqual([pid]);
    const card: Actor = { kind: "agent", detail: "claude-ai via:app" };
    // In-chat approvals are opt-in (default off): FORBIDDEN, still pending.
    expect(error(await s.pending.resolve(alice, card, pid, "approve")).code).toBe("FORBIDDEN");
    expect(value(await s.pending.list(alice, { status: "pending" })).items.map((p) => p.id)).toEqual([pid]);
    value(await s.userSettings.update(alice, { allowChatApprovals: true }));
    expect(value(await s.userSettings.get(alice))).toEqual({ allowChatApprovals: true });
    const res = value(await s.pending.resolve(alice, card, pid, "approve"));
    expect(res.status).toBe("approved");
    const revision = await t.uow.forTenant(alice, (r) => r.revisions.findById(res.revisionId as string));
    expect(revision).toMatchObject({ actor: "agent", actorDetail: "claude-ai via:app", approvedVia: "chat" });
    expect((await get(staged.recordId)).recentRevisions[0]).toMatchObject({
      actor: "agent",
      actorDetail: "claude-ai via:app",
    });
  });
});

describe("long actor details (Postgres varchar(128))", () => {
  it("a 300-char client name never makes a write fail; it is stored truncated", async () => {
    const long: Actor = { kind: "agent", detail: "n".repeat(300) };
    const created = value(
      await s.records.upsert(alice, long, { packType: "relationships", data: { name: "Ann" } }),
    );
    const staged = value(
      await s.records.upsert(alice, long, {
        packType: "recipes",
        data: { title: "Stew", ingredients: [{ item: "beans" }], instructions: ["Simmer."] },
      }),
    );
    const arch = value(await s.records.archive(alice, long, created.recordId));
    value(await s.userSettings.update(alice, { allowChatApprovals: true }));
    const resolved = value(
      await s.pending.resolve(
        alice,
        { kind: "agent", detail: `${"m".repeat(300)} via:app` },
        staged.pendingChangeId as string,
        "approve",
      ),
    );
    const userLong: Actor = { kind: "user", detail: "u".repeat(300) };
    const userWrite = await s.records.upsert(alice, userLong, {
      packType: "relationships",
      id: created.recordId,
      data: { company: "Acme" },
    });
    expect(value(userWrite).status).toBe("active");
    expect((await get(created.recordId)).recentRevisions.map((r) => r.actorDetail)).toEqual([
      "u".repeat(128),
      "n".repeat(128),
    ]);
    expect((await get(created.recordId)).pendingChanges[0]).toMatchObject({
      id: arch.pendingChangeId,
      actorDetail: "n".repeat(128),
    });
    expect((await get(resolved.recordId)).recentRevisions[0]?.actorDetail).toBe("m".repeat(128));
  });
});

describe("stale-undo guard by a user (Postgres)", () => {
  it("non-latest revision → CONFLICT with newerRevisions + newerCount; discardNewer applies directly", async () => {
    const rec = await person({ name: "Bo" });
    const first = await userEdit(rec.recordId, { company: "Acme" });
    const second = await userEdit(rec.recordId, { location: "Oslo" });
    const e = error(
      await s.history.revert(alice, user, { recordId: rec.recordId, revisionId: first.revisionId }),
    );
    expect(e).toMatchObject({
      code: "CONFLICT",
      newerCount: 1,
      newerRevisions: [{ id: second.revisionId, operation: "update", changedFields: ["location"] }],
    });
    expect((await get(rec.recordId)).data).toMatchObject({ company: "Acme", location: "Oslo" });
    const res = value(
      await s.history.revert(alice, user, {
        recordId: rec.recordId,
        revisionId: first.revisionId,
        discardNewer: true,
      }),
    );
    expect(res).toMatchObject({ status: "active", revisionId: expect.any(String) });
    const data = (await get(rec.recordId)).data;
    expect(data.company).toBeUndefined();
    expect(data.location).toBeUndefined();
    // Reverting to the same state again is a no-op: nothing written.
    const noop = value(
      await s.history.revert(alice, user, {
        recordId: rec.recordId,
        revisionId: first.revisionId,
        discardNewer: true,
      }),
    );
    expect(noop.revisionId).toBeUndefined();
    expect(noop.receipt).toMatch(/^Already in that state/);
    expect((await s.history.list(alice, rec.recordId).then(value)).items).toHaveLength(4);
  });
});

describe("pack settings (Postgres)", () => {
  it("a disabled pack blocks agent writes (create, update, archive, revert) but not the user", async () => {
    const rec = await person();
    value(await s.packSettings.update(alice, "relationships", { enabled: false }));
    const disabled = { code: "PACK_DISABLED", packType: "relationships" };
    expect(
      error(await s.records.upsert(alice, agent, { packType: "relationships", data: { name: "X" } })),
    ).toEqual(disabled);
    expect(
      error(
        await s.records.upsert(alice, agent, {
          packType: "relationships",
          id: rec.recordId,
          data: { location: "Rome" },
        }),
      ),
    ).toEqual(disabled);
    expect(error(await s.records.archive(alice, agent, rec.recordId))).toEqual(disabled);
    expect(error(await s.history.revert(alice, agent, { recordId: rec.recordId }))).toEqual(disabled);
    expect((await get(rec.recordId)).recentRevisions).toHaveLength(1);
    expect(value(await s.records.archive(alice, user, rec.recordId)).status).toBe("archived");
  });

  it("the user's capture-mode override wins over the pack default (tighten and loosen)", async () => {
    // relationships default auto → user sets suggest: agent creates are staged.
    value(await s.packSettings.update(alice, "relationships", { captureMode: "suggest" }));
    const staged = value(
      await s.records.upsert(alice, agent, { packType: "relationships", data: { name: "Cy" } }),
    );
    expect(staged).toMatchObject({ status: "pending", pendingChangeId: expect.any(String) });
    expect(
      value(await s.pending.list(alice, { status: "pending" })).items.map((p) => [p.id, p.reason]),
    ).toEqual([[staged.pendingChangeId, "capture_mode_suggest"]]);
    // ...and requesting auto cannot loosen it.
    expect(
      value(
        await s.records.upsert(alice, agent, {
          packType: "relationships",
          data: { name: "Di" },
          mode: "auto",
        }),
      ).status,
    ).toBe("pending");
    // recipes default suggest → user sets auto: agent creates apply directly.
    value(await s.packSettings.update(alice, "recipes", { captureMode: "auto" }));
    const direct = value(
      await s.records.upsert(alice, agent, {
        packType: "recipes",
        data: { title: "Toast", ingredients: [{ item: "bread" }], instructions: ["Toast it."] },
      }),
    );
    expect(direct).toMatchObject({ status: "active", revisionId: expect.any(String) });
    // Users are never staged, whatever the setting.
    expect(
      value(await s.records.upsert(alice, user, { packType: "relationships", data: { name: "Ed" } })).status,
    ).toBe("active");
  });
});

describe("recipe photos survive writes that leave them out (merge patch, spec 01 recipe photos; uploads: spec 07)", () => {
  const credit = {
    author: "Jane Doe",
    license: "CC BY 2.0",
    source_url: "https://commons.wikimedia.org/wiki/File:Pad_thai.jpg",
  };
  const recipe = (src: string) => ({
    title: "Pad Thai",
    ingredients: [{ item: "rice noodles" }],
    instructions: ["Soak the noodles."],
    photo: { src, alt: "Pad thai with lime and peanuts", credit },
  });

  it("an agent's update (staged, then approved) and a dashboard edit both keep the photo", async () => {
    const m = makeMedia(t.uow);
    const up = value(await m.media.upload(alice, FAKE_JPEG));
    const created = value(
      await m.services.records.upsert(alice, user, { packType: "recipes", data: recipe(up.src) }),
    );
    const photo = recipe(up.src).photo;
    const staged = value(
      await m.services.records.upsert(alice, agent, {
        packType: "recipes",
        id: created.recordId,
        data: { personal_tweaks: "- More lime.", rating: 4 },
      }),
    );
    expect(staged.status).toBe("pending");
    value(await m.services.pending.approve(alice, user, staged.pendingChangeId as string));
    expect((await get(created.recordId)).data).toMatchObject({ rating: 4, photo });

    value(
      await m.services.records.upsert(alice, user, {
        packType: "recipes",
        id: created.recordId,
        data: { servings: 2 },
      }),
    );
    expect((await get(created.recordId)).data).toMatchObject({ servings: 2, photo });
  });

  it("a remote or path-escaping photo src is rejected by the Validation Gate", async () => {
    for (const src of [
      "https://example.com/x.jpg",
      "/recipe-photos/../x.jpg",
      "//example.com/x.jpg",
      "/media/../x",
      "/media/00000000-0000-4000-8000-000000000001?size=l",
    ]) {
      const res = await s.records.upsert(alice, user, {
        packType: "recipes",
        data: { ...recipe(src), title: `Pad Thai ${src}` },
      });
      expect(error(res).code).toBe("VALIDATION_FAILED");
    }
  });
});
