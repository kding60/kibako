import type { Tx } from "../tenant.ts";

/**
 * Binds repositories to one tenant transaction. Closed when `forTenant` settles, so a repository
 * that escaped its callback fails loudly instead of running outside the tenant transaction.
 */
export class TenantScope {
  #tx: Tx | null;
  readonly userId: string;

  constructor(tx: Tx, userId: string) {
    this.#tx = tx;
    this.userId = userId;
  }

  get tx(): Tx {
    if (this.#tx === null) {
      throw new Error("Repository used outside its UnitOfWork.forTenant transaction");
    }
    return this.#tx;
  }

  close(): void {
    this.#tx = null;
  }
}
