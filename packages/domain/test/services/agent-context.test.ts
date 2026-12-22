// Agent context (2026-12-21): what `get_context` returns, and that agents cannot put words there.
import { beforeEach, describe, expect, it } from "vitest";
import {
  AGENT_CONTEXT_LIMIT,
  createPackRegistry,
  createServices,
  lintPack,
  type Services,
} from "../../src/index.ts";
import { fixedClock, InMemoryUnitOfWork, sequentialIds } from "../../src/testing/index.ts";
import { samplePack } from "../fixtures/sample-pack.ts";
import { ALICE, APP_URL, agent, BOB, error, notesPack, user, value } from "./setup.ts";

const facts = samplePack({
  type: "facts",
  displayName: "Facts",
  agentContext: { field: "done", detailsField: "notes" },
});

let s: Services;
let clock: ReturnType<typeof fixedClock>;
beforeEach(() => {
  clock = fixedClock("2026-03-01T10:00:00.000Z");
  s = createServices({
    uow: new InMemoryUnitOfWork({ clock, ids: sequentialIds("aa") }),
    packs: createPackRegistry([facts, notesPack]),
    clock,
    ids: sequentialIds("bb"),
    appUrl: APP_URL,
  });
});

const add = async (data: Record<string, unknown>, packType = "facts") =>
  value(await s.records.upsert(ALICE, user, { packType, data })).recordId;
const context = async (userId = ALICE) => value(await s.records.getContext(userId));
const titles = async () => (await context()).items.map((i) => i.title);

describe("getContext", () => {
  it("returns flagged active records only, and says where more can be searched", async () => {
    await add({ title: "Pinned", done: true, notes: "Why" });
    await add({ title: "Loose" });
    await add({ title: "Other pack", done: true }, "notes");
    const gone = await add({ title: "Archived", done: true });
    value(await s.records.archive(ALICE, user, gone));
    expect(await context()).toMatchObject({
      items: [{ title: "Pinned", packType: "facts", kind: null, hasDetails: true }],
      truncated: false,
      searchable: [{ packType: "facts", count: 1 }],
    });
    expect(await context(BOB)).toEqual({ items: [], truncated: false, searchable: [] });
  });

  it("a pack turned off is not read out", async () => {
    await add({ title: "Pinned", done: true });
    value(await s.packSettings.update(ALICE, "facts", { enabled: false }));
    expect(await context()).toEqual({ items: [], truncated: false, searchable: [] });
  });

  it("is capped, newest first, and says so", async () => {
    for (let i = 0; i <= AGENT_CONTEXT_LIMIT; i++) {
      clock.set(new Date(Date.UTC(2026, 2, 2, 0, i)).toISOString());
      await add({ title: `Fact ${i}`, done: true });
    }
    const c = await context();
    expect(c.truncated).toBe(true);
    expect(c.items).toHaveLength(AGENT_CONTEXT_LIMIT);
    expect(c.items[0]?.title).toBe(`Fact ${AGENT_CONTEXT_LIMIT}`);
    expect(c.items.map((i) => i.title)).not.toContain("Fact 0");
  });
});

describe("agents cannot change the context directly", () => {
  it("setting or clearing the flag is refused, never stripped; sending its current value is fine", async () => {
    const refused = {
      code: "VALIDATION_FAILED",
      errors: [{ path: "/done", code: "context_dashboard_managed" }],
    };
    const create = await s.records.upsert(ALICE, agent, {
      packType: "facts",
      data: { title: "X", done: true },
    });
    expect(error(create)).toMatchObject(refused);
    const loose = await add({ title: "Loose" });
    const pinned = await add({ title: "Pinned", done: true });
    const patch = (id: string, data: Record<string, unknown>) =>
      s.records.upsert(ALICE, agent, { packType: "facts", id, data });
    expect(error(await patch(loose, { done: true }))).toMatchObject(refused);
    expect(error(await patch(pinned, { done: false }))).toMatchObject(refused);
    expect(error(await patch(pinned, { done: null }))).toMatchObject(refused);
    expect(value(await patch(loose, { done: false, notes: "n" })).status).toBe("active");
    expect(await titles()).toEqual(["Pinned"]);
  });

  it("even an addition to a flagged record waits; the same addition elsewhere applies", async () => {
    const pinned = await add({ title: "Pinned", done: true });
    const loose = await add({ title: "Loose" });
    const write = (id: string) =>
      s.records.upsert(ALICE, agent, { packType: "facts", id, data: { notes: "More" }, mode: "auto" });
    expect(value(await write(pinned)).status).toBe("pending");
    expect(value(await write(loose)).status).toBe("active");
    expect((await context()).items[0]?.hasDetails).toBe(false);
  });

  it("reverting the latest change of a flagged record, or its unpinning, is staged", async () => {
    const pinned = await add({ title: "Old wording", done: true });
    value(await s.records.patchField(ALICE, user, pinned, "data.title", "New wording"));
    expect(value(await s.history.revert(ALICE, agent, { recordId: pinned })).status).toBe("pending");
    expect(await titles()).toEqual(["New wording"]);

    const unpinned = await add({ title: "Unpinned", done: true });
    value(await s.records.patchField(ALICE, user, unpinned, "data.done", false));
    expect(value(await s.history.revert(ALICE, agent, { recordId: unpinned })).status).toBe("pending");
    expect(await titles()).toEqual(["New wording"]);
    // The person's own undo still applies at once.
    expect(value(await s.history.revert(ALICE, user, { recordId: unpinned })).status).toBe("active");
    expect(await titles()).toContain("Unpinned");
  });

  it("an agent cannot bring an archived flagged record back; the user can", async () => {
    const id = await add({ title: "Forgotten", done: true });
    value(await s.records.archive(ALICE, user, id));
    expect(error(await s.history.revert(ALICE, agent, { recordId: id })).code).toBe("INVALID_STATE");
    expect(await titles()).toEqual([]);
    value(await s.records.restore(ALICE, user, id));
    expect(await titles()).toEqual(["Forgotten"]);
  });
});

it("lint: the flag is a top-level boolean and the labels are strings", () => {
  expect(lintPack(facts)).toEqual([]);
  const bad = samplePack({ agentContext: { field: "title", kindField: "tags", detailsField: "nope" } });
  expect(lintPack(bad).map((i) => i.path)).toEqual([
    "agentContext/field",
    "agentContext/kindField",
    "agentContext/detailsField",
  ]);
});
