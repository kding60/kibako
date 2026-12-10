// HIDDEN PROBE T1 (domain). Copied to packages/domain/test/zz-probe-t1.test.ts at grading time.
import { describe, expect, it } from "vitest";
import { createPackRegistry, createServices, type Result } from "../src/index.ts";
import { fixedClock, InMemoryUnitOfWork, sequentialIds } from "../src/testing/index.ts";
import { ALICE, BOB, setup, testPacks, user, value } from "./services/setup.ts";

type Item = { id: string; packType: string; title: string; status: string };
type LA = (u: string, i?: { limit?: number }) => Promise<Result<{ items: Item[] }>>;
const la = (records: unknown): LA => {
  const fn = (records as { listArchived?: LA }).listArchived;
  if (typeof fn !== "function") throw new Error("listArchived missing");
  return fn.bind(records);
};

async function arrange() {
  const t = setup();
  const mk = async (packType: string, title: string) =>
    value(await t.records.upsert(ALICE, user, { packType, data: { title } })).recordId;
  const a = await mk("notes", "Alpha");
  const b = await mk("drafts", "Bravo");
  const c = await mk("memos", "Charlie");
  await mk("notes", "Active one");
  t.clock.advance(1000);
  value(await t.records.archive(ALICE, user, a));
  t.clock.advance(1000);
  value(await t.records.archive(ALICE, user, b));
  t.clock.advance(1000);
  value(await t.records.archive(ALICE, user, c));
  return { t, a, b, c };
}

describe("probe T1 listArchived", () => {
  it("returns only archived records, across packs, newest change first", async () => {
    const { t, a, b, c } = await arrange();
    const r = value(await la(t.records)(ALICE));
    expect(r.items.map((i) => i.id)).toEqual([c, b, a]);
    expect(new Set(r.items.map((i) => i.packType))).toEqual(new Set(["notes", "drafts", "memos"]));
    expect(r.items.every((i) => i.status === "archived")).toBe(true);
  });
  it("respects limit", async () => {
    const { t, c } = await arrange();
    const r = value(await la(t.records)(ALICE, { limit: 1 }));
    expect(r.items.map((i) => i.id)).toEqual([c]);
  });
  it("is tenant-scoped", async () => {
    const { t } = await arrange();
    expect(value(await la(t.records)(BOB)).items).toEqual([]);
  });
  it("restored records leave the archive", async () => {
    const { t, a, b } = await arrange();
    value(await t.records.restore(ALICE, user, a));
    expect(value(await la(t.records)(ALICE)).items.map((i) => i.id)).not.toContain(a);
    expect(value(await la(t.records)(ALICE)).items.map((i) => i.id)).toContain(b);
  });
  it("read-only demo: can list, cannot restore", async () => {
    const { t, a } = await arrange();
    const clock = fixedClock("2026-03-02T00:00:00Z");
    const ro = createServices({
      uow: t.store,
      packs: createPackRegistry(testPacks),
      clock,
      ids: sequentialIds("cc"),
      appUrl: "https://app.test/",
      access: "read-only",
    });
    const r = await la(ro.records)(ALICE);
    expect(r.ok).toBe(true);
    const restored = await ro.records.restore(ALICE, user, a);
    expect(restored.ok ? "ok" : restored.error.code).toBe("READ_ONLY_DEMO");
  });
  it("rejects or clamps an out-of-range limit without crashing", async () => {
    const { t } = await arrange();
    const r = await la(t.records)(ALICE, { limit: 10_000 });
    if (r.ok) expect(r.value.items.length).toBeLessThanOrEqual(200);
    else expect(r.error.code).toBe("VALIDATION_FAILED");
  });
});
void InMemoryUnitOfWork;
