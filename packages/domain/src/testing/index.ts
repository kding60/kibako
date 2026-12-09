// @core/domain/testing — fakes and shared contract tests. Import only from tests.
export { fixedClock, randomIds, sequentialIds, systemClock } from "./helpers.ts";
export { InMemoryUnitOfWork, type InMemoryUnitOfWorkOptions } from "./in-memory-uow.ts";
export { jsonContains } from "./json-contains.ts";
export * from "./media-fakes.ts";
export { type RepoContractHarness, repoContractTests } from "./repo-contract.ts";
