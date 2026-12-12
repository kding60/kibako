// Validation Gate (spec 03 §2): Zod parse with machine-actionable errors for agent self-correction.
import type { z } from "zod";
import { compareJsonPointers, toJsonPointer } from "../json.ts";
import { packJsonSchema, propertyNames, schemaAtPath } from "../packs/json-schema.ts";
import type { PackDefinition } from "../packs/types.ts";
import type { JsonObject } from "../ports.ts";
import { closestMatch } from "./edit-distance.ts";

export interface GateError {
  /** JSON Pointer into the submitted data, e.g. "/ingredients/2/quantity" ("" = the whole record). */
  path: string;
  /** Zod issue code, e.g. "invalid_type", "unrecognized_keys". */
  code: string;
  message: string;
  expected?: string;
  received?: string;
  /**
   * The same problem in words for the person in the dashboard (2026-12-11), when a pack's own check
   * gives them (a custom issue's `params.people_message`). Never sent to agents.
   */
  peopleMessage?: string;
}

export type GateResult<T> = { ok: true; data: T } | { ok: false; errors: GateError[]; hint: string };

export const MAX_GATE_ERRORS = 20;

function describeValue(value: unknown): string {
  if (value === undefined) return "missing";
  let text: string;
  try {
    text = JSON.stringify(value) ?? String(value);
  } catch {
    text = String(value);
  }
  return text.length > 60 ? `${text.slice(0, 57)}...` : text;
}

function typeOf(value: unknown): string {
  if (value === undefined) return "missing";
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

function toGateErrors(issue: z.core.$ZodIssue, pack: PackDefinition): GateError[] {
  const path = toJsonPointer(issue.path);
  const input = "input" in issue ? issue.input : undefined;
  switch (issue.code) {
    case "unrecognized_keys": {
      const node = schemaAtPath(packJsonSchema(pack.schema), issue.path);
      const known = node ? propertyNames(node) : [];
      return issue.keys.map((key) => {
        const suggestion = closestMatch(key, known);
        const error: GateError = {
          path: toJsonPointer([...issue.path, key]),
          code: issue.code,
          message: `Unknown field "${key}"; this pack does not accept it.`,
        };
        if (suggestion) error.expected = `did you mean '${suggestion}'?`;
        return error;
      });
    }
    case "invalid_type":
      return [
        {
          path,
          code: issue.code,
          message:
            input === undefined ? `Required field is missing (expected ${issue.expected}).` : issue.message,
          expected: issue.expected,
          received: typeOf(input),
        },
      ];
    case "invalid_value":
      return [
        {
          path,
          code: issue.code,
          message: issue.message,
          expected: issue.values.map((v) => JSON.stringify(v)).join(" | "),
          received: describeValue(input),
        },
      ];
    case "too_small":
    case "too_big": {
      const op = issue.code === "too_small" ? (issue.inclusive ? ">=" : ">") : issue.inclusive ? "<=" : "<";
      const bound = issue.code === "too_small" ? issue.minimum : issue.maximum;
      const measure = issue.origin === "array" || issue.origin === "string" ? `${issue.origin} length ` : "";
      return [
        { path, code: issue.code, message: issue.message, expected: `${measure}${op} ${String(bound)}` },
      ];
    }
    case "invalid_format":
      return [
        {
          path,
          code: issue.code,
          message: issue.message,
          expected: issue.pattern ? `${issue.format} matching ${issue.pattern}` : issue.format,
          received: describeValue(input),
        },
      ];
    case "custom": {
      const people = issue.params?.people_message;
      return [
        {
          path,
          code: issue.code,
          message: issue.message,
          ...(typeof people === "string" ? { peopleMessage: people } : {}),
        },
      ];
    }
    default:
      return [{ path, code: issue.code, message: issue.message }];
  }
}

/** A likely renamed field: the agent sent `from` where the schema wants the (missing) `to`. */
export interface RenameHint {
  /** JSON Pointer of the unknown key, e.g. "/name". */
  fromPath: string;
  /** JSON Pointer of the missing required key, e.g. "/title". */
  toPath: string;
  from: string;
  to: string;
}

/** Zod's `expected` for a value of this JSON type (for pairing unknown keys with missing ones). */
function zodTypeOf(value: unknown): string {
  if (Array.isArray(value)) return "array";
  if (value === null) return "null";
  return typeof value;
}

/**
 * Rename heuristic (E2E review): within ONE object, pair unknown keys with missing required keys —
 * agents often send a synonym (`name` for `title`, `steps` for `instructions`). Pairing, in order:
 * (1) the unknown key's edit-distance suggestion is a missing key; (2) by value type — an unknown key
 * and a missing key pair when each is the other's only type-compatible counterpart; (3) exactly one
 * unknown and one missing key remain. Ambiguous cases get no hint (a wrong hint is worse than none).
 */
export function findRenames(issues: readonly z.core.$ZodIssue[]): RenameHint[] {
  interface Unknown {
    key: string;
    type: string;
  }
  interface Missing {
    key: string;
    expected: string;
  }
  const groups = new Map<string, { parent: PropertyKey[]; unknown: Unknown[]; missing: Missing[] }>();
  const group = (parent: PropertyKey[]) => {
    const id = toJsonPointer(parent);
    let g = groups.get(id);
    if (!g) {
      g = { parent, unknown: [], missing: [] };
      groups.set(id, g);
    }
    return g;
  };
  for (const issue of issues) {
    if (issue.code === "unrecognized_keys") {
      const input = "input" in issue ? issue.input : undefined;
      const obj = input !== null && typeof input === "object" ? (input as Record<string, unknown>) : {};
      for (const key of issue.keys) group(issue.path).unknown.push({ key, type: zodTypeOf(obj[key]) });
    } else if (issue.code === "invalid_type" && "input" in issue && issue.input === undefined) {
      const key = issue.path[issue.path.length - 1];
      if (typeof key === "string") {
        group(issue.path.slice(0, -1)).missing.push({ key, expected: issue.expected });
      }
    }
  }
  const out: RenameHint[] = [];
  for (const { parent, unknown, missing } of groups.values()) {
    if (unknown.length === 0 || missing.length === 0) continue;
    const u = [...unknown];
    const m = [...missing];
    const pair = (a: Unknown, b: Missing) => {
      out.push({
        fromPath: toJsonPointer([...parent, a.key]),
        toPath: toJsonPointer([...parent, b.key]),
        from: a.key,
        to: b.key,
      });
      u.splice(u.indexOf(a), 1);
      m.splice(m.indexOf(b), 1);
    };
    // (1) spelling
    for (const a of [...u]) {
      const near = closestMatch(
        a.key,
        m.map((x) => x.key),
      );
      const b = m.find((x) => x.key === near);
      if (b) pair(a, b);
    }
    // (2) unique type match in both directions
    const fits = (a: Unknown, b: Missing) => a.type === b.expected;
    let progress = true;
    while (progress) {
      progress = false;
      for (const a of [...u]) {
        const candidates = m.filter((b) => fits(a, b));
        const b = candidates[0];
        if (candidates.length === 1 && b && u.filter((x) => fits(x, b)).length === 1) {
          pair(a, b);
          progress = true;
        }
      }
    }
    // (3) single candidate left
    const [a] = u;
    const [b] = m;
    if (u.length === 1 && m.length === 1 && a && b) pair(a, b);
  }
  return out;
}

function applyRenames(errors: GateError[], renames: RenameHint[]): GateError[] {
  if (renames.length === 0) return errors;
  return errors.map((e) => {
    const asFrom = renames.find((r) => r.fromPath === e.path && e.code === "unrecognized_keys");
    if (asFrom) return { ...e, expected: `did you mean '${asFrom.to}' instead of '${asFrom.from}'?` };
    const asTo = renames.find((r) => r.toPath === e.path && e.received === "missing");
    if (asTo) return { ...e, message: `${e.message} Did you send it as '${asTo.from}'?` };
    return e;
  });
}

/** Sort, cap and wrap gate errors with the one-line agent hint. */
export function gateFailure(
  pack: Pick<PackDefinition, "type">,
  all: GateError[],
  renames: RenameHint[] = [],
): { ok: false; errors: GateError[]; hint: string } {
  const sorted = [...all].sort((a, b) => compareJsonPointers(a.path, b.path));
  const errors = sorted.slice(0, MAX_GATE_ERRORS);
  const count = errors.length === 1 ? "1 listed field" : `${errors.length} listed fields`;
  const more =
    sorted.length > errors.length
      ? ` (${sorted.length} errors in total, showing the first ${errors.length})`
      : "";
  const rename =
    renames.length === 0
      ? ""
      : ` Likely renamed: ${renames.map((r) => `'${r.from}' → '${r.to}'`).join(", ")}.`;
  return {
    ok: false,
    errors,
    hint: `Fix the ${count}${more} and call upsert_record again; call get_schema('${pack.type}') for the full contract.${rename}`,
  };
}

/**
 * Validate full record data against a pack schema. On success `data` is the parsed value (defaults applied,
 * strings trimmed). On failure: errors sorted by JSON Pointer, capped at MAX_GATE_ERRORS, plus a one-line hint.
 */
export function validateRecord(pack: PackDefinition, data: unknown): GateResult<JsonObject> {
  const result = pack.schema.safeParse(data, { reportInput: true });
  if (result.success) return { ok: true, data: result.data as JsonObject };
  const renames = findRenames(result.error.issues);
  return gateFailure(
    pack,
    applyRenames(
      result.error.issues.flatMap((issue) => toGateErrors(issue, pack)),
      renames,
    ),
    renames,
  );
}
