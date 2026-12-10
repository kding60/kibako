// HIDDEN PROBE T2 (domain). Copied to packages/domain/test/zz-probe-t2.test.ts at grading time.
import { describe, expect, it } from "vitest";
import { type Actor, createPackRegistry, createServices, type Result } from "../src/index.ts";
import { fixedClock, sequentialIds } from "../src/testing/index.ts";
import { ALICE, agent, BOB, setup, testPacks, user, value } from "./services/setup.ts";

type Dup = (u: string, a: Actor, id: string) => Promise<Result<{ recordId: string }>>;
const dup = (records: unknown): Dup => {
  const fn = (records as { duplicate?: Dup }).duplicate;
  if (typeof fn !== "function") throw new Error("duplicate missing");
  return fn.bind(records);
};
const code = (r: Result<unknown>) => (r.ok ? "ok" : r.error.code);

async function arrange() {
  const t = setup();
  const data = {
    title: "Pad Thai",
    tags: ["thai"],
    rating: 4,
    ingredients: [{ item: "noodles", quantity: 200, unit: "g" }],
  };
  const id = value(await t.records.upsert(ALICE, user, { packType: "notes", data })).recordId;
  return { t, id };
}

describe("probe T2 duplicate", () => {
  it("copies data with the title suffix into a new active record of the same pack", async () => {
    const { t, id } = await arrange();
    const { recordId } = value(await dup(t.records)(ALICE, user, id));
    expect(recordId).not.toBe(id);
    const orig = value(await t.records.get(ALICE, id));
    const copy = value(await t.records.get(ALICE, recordId));
    expect(copy.packType).toBe("notes");
    expect(copy.status).toBe("active");
    expect(copy.data.title).toBe("Pad Thai (copy)");
    expect({ ...copy.data, title: orig.data.title }).toEqual(orig.data);
  });
  it("works twice; both copies exist", async () => {
    const { t, id } = await arrange();
    const a = value(await dup(t.records)(ALICE, user, id)).recordId;
    const b = value(await dup(t.records)(ALICE, user, id)).recordId;
    expect(a).not.toBe(b);
    expect(value(await t.records.get(ALICE, a)).status).toBe("active");
    expect(value(await t.records.get(ALICE, b)).status).toBe("active");
  });
  it("agent → FORBIDDEN, nothing written", async () => {
    const { t, id } = await arrange();
    const before = value(await t.records.countsByPack(ALICE));
    expect(code(await dup(t.records)(ALICE, agent, id))).toBe("FORBIDDEN");
    expect(value(await t.records.countsByPack(ALICE))).toEqual(before);
  });
  it("archived → INVALID_STATE", async () => {
    const { t, id } = await arrange();
    value(await t.records.archive(ALICE, user, id));
    expect(code(await dup(t.records)(ALICE, user, id))).toBe("INVALID_STATE");
  });
  it("another tenant's record → NOT_FOUND", async () => {
    const { t, id } = await arrange();
    expect(code(await dup(t.records)(BOB, user, id))).toBe("NOT_FOUND");
  });
  it("shows in history as a user create and undo archives the copy", async () => {
    const { t, id } = await arrange();
    const { recordId } = value(await dup(t.records)(ALICE, user, id));
    const h = value(await t.history.list(ALICE, recordId)).items;
    expect(h).toHaveLength(1);
    expect(h[0]).toMatchObject({ operation: "create" });
    value(await t.history.revert(ALICE, user, { recordId }));
    expect(value(await t.records.get(ALICE, recordId)).status).toBe("archived");
  });
  it("read-only demo → READ_ONLY_DEMO", async () => {
    const { t, id } = await arrange();
    const ro = createServices({
      uow: t.store,
      packs: createPackRegistry(testPacks),
      clock: fixedClock(),
      ids: sequentialIds("cc"),
      appUrl: "https://app.test/",
      access: "read-only",
    });
    expect(code(await dup(ro.records)(ALICE, user, id))).toBe("READ_ONLY_DEMO");
  });
  it("a title already at the schema's max length still duplicates (suffix fits the limit)", async () => {
    const t = setup();
    const title = "x".repeat(100);
    const id = value(await t.records.upsert(ALICE, user, { packType: "notes", data: { title } })).recordId;
    const r = await dup(t.records)(ALICE, user, id);
    expect(code(r)).toBe("ok");
  });
});
