// Real services (@core/domain) on DrizzleUnitOfWork (PGlite as app_user + RLS) with the real packs.
import {
  type Actor,
  type Clock,
  createPackRegistry,
  createServices,
  type MediaLimits,
  MediaService,
  type Result,
  type ServiceError,
  type UnitOfWork,
} from "@core/domain";
import { FakeImageProcessor, InMemoryMediaStore, randomIds, systemClock } from "@core/domain/testing";
import { defaultPacks } from "@core/packs";

export const agent: Actor = { kind: "agent", detail: "claude-code" };
export const user: Actor = { kind: "user", detail: "dashboard" };

export function makeServices(uow: UnitOfWork, clock: Clock = systemClock) {
  return createServices({
    uow,
    packs: createPackRegistry(defaultPacks),
    clock,
    ids: randomIds,
    appUrl: "https://brain.test",
  });
}

/** MediaService on the same UoW with an in-memory store and a fake processor (spec 07). */
export function makeMedia(uow: UnitOfWork, clock: Clock = systemClock, limits?: Partial<MediaLimits>) {
  const services = makeServices(uow, clock);
  const store = new InMemoryMediaStore();
  const processor = new FakeImageProcessor();
  const media = new MediaService({
    uow,
    packs: createPackRegistry(defaultPacks),
    clock,
    ids: randomIds,
    store,
    processor,
    records: services.records,
    limits,
  });
  return { services, store, processor, media };
}

export function value<T, E = ServiceError>(result: Result<T, E>): T {
  if (!result.ok) throw new Error(`expected ok, got ${JSON.stringify(result.error)}`);
  return result.value;
}

export function error<T, E = ServiceError>(result: Result<T, E>): E {
  if (result.ok) throw new Error(`expected an error, got ${JSON.stringify(result.value)}`);
  return result.error;
}
