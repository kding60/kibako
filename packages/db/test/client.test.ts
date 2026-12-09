import { describe, expect, it } from "vitest";
import { closeDb, createDb, driverFor, isNeonUrl } from "../src/client.ts";

describe("createDb driver selection (ADR-2)", () => {
  it("uses neon-serverless only for *.neon.tech hosts", () => {
    expect(isNeonUrl("postgres://u:p@ep-cool-1234.us-east-2.aws.neon.tech/db?sslmode=require")).toBe(true);
    expect(isNeonUrl("postgres://u:p@neon.tech/db")).toBe(true);
    expect(isNeonUrl("postgres://u:p@notneon.tech/db")).toBe(false);
    expect(isNeonUrl("postgres://u:p@neon.tech.evil.com/db")).toBe(false);
    expect(isNeonUrl("postgres://app_user:app_user@127.0.0.1:5433/postgres")).toBe(false);
    expect(isNeonUrl("not a url")).toBe(false);
  });

  it("maps targets to drivers", () => {
    expect(driverFor({ url: "postgres://x@db.neon.tech/db" })).toBe("neon-serverless");
    expect(driverFor({ url: "postgres://x@localhost:5432/db" })).toBe("node-postgres");
  });

  it("creates lazily-connecting pools that can be closed without connecting", async () => {
    for (const url of ["postgres://x@localhost:1/db", "postgres://x@ep-x.neon.tech/db"]) {
      const db = createDb({ url });
      expect(typeof db.transaction).toBe("function");
      await closeDb(db);
    }
  });
});
