// Pack contract (spec 01 §1). A pack is pure data + a Zod schema; no code paths besides migrations.
import type { z } from "zod";
import type { CoverProvider } from "../covers/match.ts";
import type { CaptureMode } from "../ports.ts";
import type { ViewConfig } from "../views/schema.ts";

export const PACK_TYPE_PATTERN = /^[a-z][a-z0-9_]{1,63}$/;

/** v → v+1 migration, keyed by the version it migrates *from*. */
export type PackMigration = (data: unknown) => unknown;

export interface PackDefinition<S extends z.ZodObject = z.ZodObject> {
  /** Slug, /^[a-z][a-z0-9_]{1,63}$/, e.g. "relationships". */
  type: string;
  /** Current schema version, integer >= 1. */
  version: number;
  displayName: string;
  /**
   * One line for assistants ("the user's …"), shown in the get_schema list. The dashboard shows
   * `dashboardLead` instead when the pack has one.
   */
  description: string;
  /**
   * Dashboard-only lead under the pack's page title, written for the person ("you"). Never sent to
   * assistants. Where it is missing the dashboard rewrites `description` for the reader.
   */
  dashboardLead?: string;
  /** lucide icon name, e.g. "users". */
  icon: string;
  /** Pack default capture mode; a user setting may override it. */
  captureMode: CaptureMode;
  /**
   * Zod object; MUST be strict at the top level and in every nested object. It may carry a refinement
   * across fields (Shelf's kind-only fields), so never call `.partial()`, `.pick()` or `.omit()` on a
   * pack schema: Zod refuses them on refined objects. Read `.shape` instead.
   */
  schema: S;
  /** Top-level keys used for duplicate detection (ADR-9). */
  identityFields: string[];
  /** Top-level key used in receipts and headers. */
  titleField: string;
  /** Agent-facing markdown: when/why/how to capture. Becomes SKILL.md and get_schema.instructions. */
  skill: string;
  /** Default view config. */
  view: ViewConfig;
  /**
   * Dashboard-only form hints, keyed by top-level schema key, written for the person editing a
   * record. The schema's `describe()` text is written for assistants and stays the agent contract;
   * where a key is missing here the dashboard derives a hint from that description.
   */
  fieldHints?: Record<string, string>;
  /**
   * Top-level keys (string or string[]) holding case-insensitive keywords that the schema itself
   * stores trimmed and lowercase ("thai", ["weeknight"]). Dashboard-only: forms may show such a value
   * capitalised and accept any casing, because the Validation Gate normalises what is sent. Lint
   * checks that the schema really normalises each one.
   */
  keywordFields?: string[];
  migrations?: Record<number, PackMigration>;
  /**
   * Link previews (spec 08): the top-level key holding the record's source link (an http(s) URL
   * string) and, optionally, the top-level photo field the server may fill from that page's photo
   * when the record has none. Lint: both are top-level keys; `photoField` has the photo shape.
   */
  sourceLink?: { field: string; photoField?: string };
  /**
   * Covers (2026-12-11): which public catalogue to ask for a record's cover, by the value of
   * `kindField` (e.g. books → Open Library, shows → TVmaze); kinds not listed get none. The server
   * looks once after a save and keeps a link to the provider's image, never the image. Lint: the
   * fields are top-level keys.
   */
  coverLookup?: {
    kindField: string;
    providers: Readonly<Record<string, CoverProvider>>;
    titleField: string;
    creatorField?: string;
    yearField?: string;
    /** A top-level list of the record's other names for the work; any may match. */
    otherTitlesField?: string;
  };
  /**
   * Agent context (2026-12-21): records whose top-level boolean `field` is true are told to every
   * connected assistant at the start of a conversation (`get_context`). Only the person can set or
   * clear it, and agent changes to such a record always wait for approval. `kindField` and
   * `detailsField` (strings) label the entry and say that there is more to read. Lint: the fields are
   * top-level keys.
   */
  agentContext?: { field: string; kindField?: string; detailsField?: string };
}
