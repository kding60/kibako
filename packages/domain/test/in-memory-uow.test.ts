import { describe, expect, it } from "vitest";
import type { TenantRepos } from "../src/index.ts";
import { fixedClock, InMemoryUnitOfWork, repoContractTests, sequentialIds } from "../src/testing/index.ts";

let users = 0;
repoContractTests("InMemoryUnitOfWork", async () => ({
  uow: new InMemoryUnitOfWork(),
  seedUser: async () => `user-${++users}`,
}));

repoContractTests("InMemoryUnitOfWork (fixed clock, sequential ids)", async () => ({
  uow: new InMemoryUnitOfWork({ clock: fixedClock(), ids: sequentialIds() }),
  seedUser: async () => `user-${++users}`,
}));

describe("InMemoryUnitOfWork specifics", () => {
  it("uses the injected clock and id generator", async () => {
    const clock = fixedClock("2026-05-01T10:00:00Z");
    const uow = new InMemoryUnitOfWork({ clock, ids: sequentialIds("ab") });
    const rec = await uow.forTenant("u1", (r) =>
      r.records.insert({ packType: "p", schemaVersion: 1, data: {}, searchText: "" }),
    );
    expect(rec.id).toBe("000000ab-0000-4000-8000-000000000001");
    expect(rec.createdAt.toISOString()).toBe("2026-05-01T10:00:00.000Z");
    clock.advance(1000);
    const updated = await uow.forTenant("u1", (r) => r.records.update(rec.id, { status: "archived" }));
    expect(updated.updatedAt.toISOString()).toBe("2026-05-01T10:00:01.000Z");
  });

  it("seq keeps increasing after a rollback (never reused)", async () => {
    const uow = new InMemoryUnitOfWork();
    const input = (recordId: string) => ({
      recordId,
      packType: "p",
      operation: "create" as const,
      schemaVersion: 1,
      previousData: null,
      newData: {},
      previousStatus: null,
      newStatus: "active" as const,
      actor: "user" as const,
      actorDetail: null,
      revertsRevisionId: null,
    });
    const first = await uow.forTenant("u1", (r) => r.revisions.insert(input("a")));
    await expect(
      uow.forTenant("u1", async (r) => {
        await r.revisions.insert(input("b"));
        throw new Error("rollback");
      }),
    ).rejects.toThrow("rollback");
    const third = await uow.forTenant("u1", (r) => r.revisions.insert(input("c")));
    expect(third.seq).toBeGreaterThan(first.seq + 1);
  });

  it("repos cannot be used after forTenant settles", async () => {
    const uow = new InMemoryUnitOfWork();
    let leaked: TenantRepos | undefined;
    await uow.forTenant("u1", async (r) => {
      leaked = r;
    });
    await expect(async () => leaked?.records.countsByPack()).rejects.toThrow(/outside its forTenant/);
  });

  it("rejects an empty userId", async () => {
    await expect(new InMemoryUnitOfWork().forTenant("", async () => 1)).rejects.toThrow();
  });

  it("serializes concurrent transactions so a rollback cannot clobber another tenant's commit", async () => {
    const uow = new InMemoryUnitOfWork();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const failing = uow.forTenant("u1", async (r) => {
      await r.records.insert({ packType: "p", schemaVersion: 1, data: { n: 1 }, searchText: "" });
      await gate;
      throw new Error("fail");
    });
    const succeeding = uow.forTenant("u2", (r) =>
      r.records.insert({ packType: "p", schemaVersion: 1, data: { n: 2 }, searchText: "" }),
    );
    release();
    await expect(failing).rejects.toThrow("fail");
    const kept = await succeeding;
    expect(await uow.forTenant("u2", (r) => r.records.findById(kept.id))).not.toBeNull();
    expect(await uow.forTenant("u1", (r) => r.records.countsByPack())).toEqual({});
  });
});
