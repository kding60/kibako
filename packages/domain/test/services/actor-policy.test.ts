// Safe defaults for actors (M3 review): only `kind === "user"` is privileged; any other kind gets
// agent behaviour; actor details are truncated to 128 chars wherever they are persisted.
import { beforeEach, describe, expect, it } from "vitest";
import { type Actor, MAX_ACTOR_DETAIL_LENGTH, persistedActorDetail } from "../../src/index.ts";
import { ALICE, error, setup, user, value } from "./setup.ts";

let t: ReturnType<typeof setup>;
beforeEach(() => {
  t = setup();
});

/** Not a kind the type allows — simulates a future/unknown actor kind reaching the services. */
const unknownKind = { kind: "integration", detail: "zapier" } as unknown as Actor;

describe("unknown actor kinds get agent behaviour", () => {
  it("staged writes, staged archive and revert-of-create, no restore, no approve, PACK_DISABLED", async () => {
    const staged = value(
      await t.records.upsert(ALICE, unknownKind, { packType: "drafts", data: { title: "Idea" } }),
    );
    expect(staged.status).toBe("pending");
    const rec = value(await t.records.upsert(ALICE, user, { packType: "notes", data: { title: "A" } }));
    const destructive = value(
      await t.records.upsert(ALICE, unknownKind, {
        packType: "notes",
        id: rec.recordId,
        data: { title: "B" },
      }),
    );
    expect(destructive.status).toBe("pending");
    expect(value(await t.records.archive(ALICE, unknownKind, rec.recordId)).status).toBe("pending");
    expect(
      value(
        await t.history.revert(ALICE, unknownKind, { recordId: rec.recordId, revisionId: rec.revisionId }),
      ).status,
    ).toBe("pending");
    expect(error(await t.pending.approve(ALICE, unknownKind, staged.pendingChangeId as string)).code).toBe(
      "FORBIDDEN",
    );
    value(await t.records.archive(ALICE, user, rec.recordId));
    expect(error(await t.records.restore(ALICE, unknownKind, rec.recordId)).code).toBe("INVALID_STATE");
    value(await t.packSettings.update(ALICE, "notes", { enabled: false }));
    expect(
      error(await t.records.upsert(ALICE, unknownKind, { packType: "notes", data: { title: "C" } })).code,
    ).toBe("PACK_DISABLED");
    // Revisions written for it are attributed to "agent", never "user".
    const created = value(
      await t.records.upsert(ALICE, unknownKind, { packType: "memos", data: { title: "M" }, mode: "auto" }),
    );
    expect(await t.as(ALICE, (r) => r.revisions.findById(created.revisionId as string))).toMatchObject({
      actor: "agent",
    });
  });
});

describe("actor detail truncation", () => {
  it("persistedActorDetail caps at 128 chars and keeps null", () => {
    expect(MAX_ACTOR_DETAIL_LENGTH).toBe(128);
    expect(persistedActorDetail("x".repeat(300))).toBe("x".repeat(128));
    expect(persistedActorDetail("short")).toBe("short");
    expect(persistedActorDetail(null)).toBeNull();
  });

  it("a 300-char client name is stored truncated on revisions and pending changes", async () => {
    const long: Actor = { kind: "agent", detail: "c".repeat(300) };
    const created = value(await t.records.upsert(ALICE, long, { packType: "notes", data: { title: "A" } }));
    const staged = value(await t.records.upsert(ALICE, long, { packType: "drafts", data: { title: "D" } }));
    const arch = value(await t.records.archive(ALICE, long, created.recordId));
    await t.as(ALICE, (r) => r.userSettings.update({ allowChatApprovals: true }));
    const resolved = value(
      await t.pending.resolve(
        ALICE,
        { kind: "agent", detail: `${"r".repeat(300)} via:app` },
        staged.pendingChangeId as string,
        "approve",
      ),
    );
    await t.as(ALICE, async (r) => {
      expect((await r.revisions.findById(created.revisionId as string))?.actorDetail).toBe("c".repeat(128));
      expect((await r.pending.findById(staged.pendingChangeId as string))?.actorDetail).toBe("c".repeat(128));
      expect((await r.pending.findById(arch.pendingChangeId as string))?.actorDetail).toBe("c".repeat(128));
      expect((await r.revisions.findById(resolved.revisionId as string))?.actorDetail).toBe("r".repeat(128));
    });
  });
});
