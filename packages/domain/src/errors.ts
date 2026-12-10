// Exceptions for bugs / misconfiguration. Expected failures are Result values, never these.
import type { LintIssue } from "./packs/lint.ts";

export class DomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export class UnknownPackError extends DomainError {
  readonly packType: string;
  constructor(packType: string) {
    super(`Unknown pack type "${packType}"`);
    this.packType = packType;
  }
}

export class DuplicatePackError extends DomainError {
  readonly packType: string;
  constructor(packType: string) {
    super(`Pack type "${packType}" is registered more than once`);
    this.packType = packType;
  }
}

export class PackLintError extends DomainError {
  readonly packType: string;
  readonly issues: LintIssue[];
  constructor(packType: string, issues: LintIssue[]) {
    super(
      `Pack "${packType}" failed lint:\n${issues.map((i) => `- [${i.rule}] ${i.path}: ${i.message}`).join("\n")}`,
    );
    this.packType = packType;
    this.issues = issues;
  }
}

export class MissingMigrationError extends DomainError {
  readonly packType: string;
  readonly fromVersion: number;
  constructor(packType: string, fromVersion: number) {
    super(`Pack "${packType}" has no migration from version ${fromVersion}`);
    this.packType = packType;
    this.fromVersion = fromVersion;
  }
}

export class UnsafeKeyError extends DomainError {
  readonly key: string;
  /** JSON Pointer of the offending key inside the patch (e.g. "/a/__proto__"). */
  readonly path: string;
  constructor(key: string, path = "") {
    super(`Refusing unsafe key "${key}"`);
    this.key = key;
    this.path = path;
  }
}

// ---- Repository (port) errors: thrown identically by every UnitOfWork adapter (spec 03 §1). ----

/** `records.update` / `pending.resolve` on an id that does not exist for this tenant. */
export class RecordNotFoundError extends DomainError {
  readonly entity: string;
  readonly id: string;
  constructor(entity: string, id: string) {
    super(`${entity} ${id} not found`);
    this.entity = entity;
    this.id = id;
  }
}

/** A `records.list` cursor that this adapter did not issue (malformed or tampered). */
export class InvalidCursorError extends DomainError {
  constructor() {
    super("Invalid pagination cursor");
  }
}

/**
 * A conditional state transition found the row in a different state, e.g. `pending.resolve` on a
 * change that is no longer `pending` (double approve / approve-vs-reject race). Nothing was changed.
 */
export class StaleStateError extends DomainError {
  readonly entity: string;
  readonly id: string;
  readonly expected: string;
  readonly actual: string;
  constructor(entity: string, id: string, expected: string, actual: string) {
    super(`${entity} ${id} is "${actual}", expected "${expected}"`);
    this.entity = entity;
    this.id = id;
    this.expected = expected;
    this.actual = actual;
  }
}

/**
 * `records.insert` with a caller-supplied id that is already taken. Deliberately does not say by
 * whom: the id may belong to another tenant, and revealing that would be an existence oracle.
 */
export class IdConflictError extends DomainError {
  constructor() {
    super("Record id is not available");
  }
}

/**
 * A write attempted through a read-only principal's repositories (spec 09 D3): the public demo's
 * backstop when a service method that is not a declared read tries to change tenant data.
 * `runService` maps it to the `READ_ONLY_DEMO` service error.
 */
export class ReadOnlyError extends DomainError {
  /** `repo.method` that was refused, e.g. "records.insert". */
  readonly operation: string;
  constructor(operation: string) {
    super(`Refusing ${operation}: this principal is read-only`);
    this.operation = operation;
  }
}
