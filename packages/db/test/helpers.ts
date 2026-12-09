import type { RecordEntity, TenantRepos } from "@core/domain";

/** Postgres SQLSTATE of a (possibly DrizzleQueryError-wrapped) driver error. */
export function sqlState(err: unknown): string | undefined {
  let e: unknown = err;
  for (let i = 0; i < 3 && e instanceof Error; i++) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) return code;
    e = e.cause;
  }
  return undefined;
}

export async function insertRecord(
  repos: TenantRepos,
  packType: string,
  data: Record<string, unknown>,
  searchText = Object.values(data)
    .flat()
    .filter((v) => typeof v === "string")
    .join(" "),
): Promise<RecordEntity> {
  return repos.records.insert({ packType, schemaVersion: 1, data, searchText });
}
