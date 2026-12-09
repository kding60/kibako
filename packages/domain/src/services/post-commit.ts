// Post-commit hook (spec 08 L3): tells a listener which records a tenant transaction inserted or
// updated, once the transaction has committed. Rolled-back transactions (thrown errors, including
// ServiceAbort) notify nothing. Used by createServices; the web layer schedules link-preview work
// with it.
import type { RecordRepo, TenantRepos, UnitOfWork } from "../ports.ts";

export type RecordWrittenListener = (userId: string, recordId: string) => void;

export function notifyingUnitOfWork(
  inner: UnitOfWork,
  listener: RecordWrittenListener,
  onListenerError: (error: unknown) => void = () => undefined,
): UnitOfWork {
  return {
    async forTenant<T>(userId: string, fn: (repos: TenantRepos) => Promise<T>): Promise<T> {
      const touched = new Set<string>();
      const result = await inner.forTenant(userId, (repos) =>
        fn({ ...repos, records: watchRecords(repos.records, touched) }),
      );
      for (const recordId of touched) {
        try {
          listener(userId, recordId);
        } catch (error) {
          onListenerError(error);
        }
      }
      return result;
    },
  };
}

function watchRecords(records: RecordRepo, touched: Set<string>): RecordRepo {
  return new Proxy(records, {
    get(target, prop, receiver) {
      const value: unknown = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;
      if (prop === "insert") {
        return async (...args: Parameters<RecordRepo["insert"]>) => {
          const record = await target.insert(...args);
          touched.add(record.id);
          return record;
        };
      }
      if (prop === "update") {
        return async (...args: Parameters<RecordRepo["update"]>) => {
          const record = await target.update(...args);
          touched.add(record.id);
          return record;
        };
      }
      return (value as (...a: unknown[]) => unknown).bind(target);
    },
  });
}
