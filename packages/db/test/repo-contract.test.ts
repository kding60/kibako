/**
 * Shared port contract (spec 03 §1) from @core/domain/testing, run against DrizzleUnitOfWork on
 * PGlite as app_user. The same suite runs against InMemoryUnitOfWork in @core/domain, so the
 * fake cannot drift from the real adapter.
 */
import { repoContractTests } from "@core/domain/testing";
import { afterAll, beforeAll } from "vitest";
import { createTestDb, type TestDb } from "../src/testing/index.ts";

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});

repoContractTests("DrizzleUnitOfWork (PGlite, app_user + RLS)", async () => {
  // One PGlite per file (spec 02 §6); truncate between tests instead of re-migrating.
  await t.reset();
  return { uow: t.uow, seedUser: () => t.seedUser() };
});
