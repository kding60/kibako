// RecordService (spec 03 §4.1): schema discovery, reads, lexical search and the write path.
import { isPlainObject } from "../json.ts";
import type { JsonSchemaNode } from "../packs/json-schema.ts";
import type { PackDefinition } from "../packs/types.ts";
import type {
  Actor,
  CaptureMode,
  JsonObject,
  PackSetting,
  PendingChangeEntity,
  RecordEntity,
  RecordStatus,
  TenantRepos,
} from "../ports.ts";
import type { GateError } from "../validation/validate-record.ts";
import { validateRecord } from "../validation/validate-record.ts";
import { fieldRefSegments } from "../views/get-field.ts";
import { collectRecordRefs, RECORD_ID_PATTERN } from "../views/related.ts";
import { effectiveCaptureMode, type RequestedMode } from "../write-policy/capture-mode.ts";
import { prepareUpdate } from "../write-policy/prepare-update.ts";
import { AGENT_CONTEXT_LIMIT, assertAgentLeavesContext, inAgentContext } from "./agent-context.ts";
import { assertAgentLeavesPhotos } from "./media-refs.ts";
import { formatReceipt } from "./receipt.ts";
import { assertRelatedTargets } from "./record-links.ts";
import { err, ok, type Result, type RevisionSummary } from "./result.ts";
import {
  assertAgentMayWrite,
  changedFields,
  fail,
  isUser,
  makeUrls,
  notFound,
  readData,
  requirePack,
  revertedRefs,
  runService,
  type ServiceDeps,
  summarizeRevision,
  titleOf,
  type Urls,
  validationFailed,
} from "./support.ts";
import {
  changeStatus,
  createRecord,
  replaceData,
  revisionActor,
  stageArchive,
  stagePending,
} from "./writes.ts";

export interface PackListing {
  packs: {
    type: string;
    displayName: string;
    description: string;
    icon: string;
    /** Effective base mode: the user's setting, else the pack default. */
    captureMode: CaptureMode;
    enabled: boolean;
  }[];
}

export interface PackSchema {
  pack_type: string;
  display_name: string;
  version: number;
  /** Agent-facing JSON Schema (input view). */
  schema: JsonSchemaNode;
  /** Effective base mode: the user's setting, else the pack default. */
  capture_mode: CaptureMode;
  enabled: boolean;
  /** The pack skill (markdown). */
  instructions: string;
  identity_fields: string[];
  title_field: string;
}

/** A record as services return it: data upcast to the pack's current version (ADR-11). */
export interface RecordSummary {
  id: string;
  packType: string;
  title: string;
  status: RecordStatus;
  /** Always the pack's current version (data is upcast on read). */
  schemaVersion: number;
  data: JsonObject;
  createdAt: Date;
  updatedAt: Date;
}

/** A record this one links to (its `related` list, in order), resolved for display. */
export interface RelatedRecord {
  id: string;
  packType: string;
  title: string;
  /** An archived record stays linked; the page shows it muted. */
  status: RecordStatus;
  note: string | null;
}

/** A record linking to this one ("Linked from"): always active. */
export interface LinkingRecord {
  id: string;
  packType: string;
  title: string;
  /** The linking record's note about this one, if it wrote one. */
  note: string | null;
  linkedAt: Date;
}

/** A record connected to another, whichever of the two holds the link: always active. */
export interface ConnectedRecord {
  id: string;
  packType: string;
  title: string;
  /** What the link says about the connection. */
  note: string | null;
}

export interface RecordDetail extends RecordSummary {
  /** Changes for this record still waiting in the Pending Inbox, oldest first. */
  pendingChanges: PendingChangeEntity[];
  /** Last 5 revisions, newest first. */
  recentRevisions: RevisionSummary[];
  /** The records this one links to, in its own order (unknown ids are left out). */
  related: RelatedRecord[];
  /** Active records linking to this one, newest link first; `truncated` when there are more. */
  linkedFrom: { items: LinkingRecord[]; truncated: boolean };
}

export interface SearchInput {
  packType?: string;
  /** Top-level schema keys only; values: string | number | boolean | null | array of those. */
  filters?: Record<string, unknown>;
  query?: string;
  /** Accepted and treated as lexical text (ADR-12); `query` wins if both are given. */
  semanticQuery?: string;
  /** 1..50, default 20. */
  limit?: number;
  includeArchived?: boolean;
  /** Only records that link to this record id. */
  linkedTo?: string;
}

export interface SearchHit extends RecordSummary {
  score: number;
}

/** One record every connected assistant is told about (pack `agentContext`). */
export interface AgentContextItem {
  id: string;
  packType: string;
  title: string;
  kind: string | null;
  /** There is more to read with `get`. */
  hasDetails: boolean;
  updatedAt: Date;
}

export interface AgentContext {
  /** Most recently changed first, at most AGENT_CONTEXT_LIMIT. */
  items: AgentContextItem[];
  /** The person flagged more than the limit; the older ones are left out. */
  truncated: boolean;
  /** Packs holding further records to search when a topic comes up, with how many. */
  searchable: { packType: string; count: number }[];
}

export interface UpsertInput {
  packType: string;
  /** Absent → create (data is the full record). Present → update (data is an RFC 7386 merge patch). */
  id?: string;
  data: JsonObject;
  mode?: RequestedMode;
  allowDuplicate?: boolean;
}

export interface WriteResult {
  recordId: string;
  status: "active" | "pending";
  /** Present whenever a revision was written (undo exactly this write with HistoryService.revert). */
  revisionId?: string;
  pendingChangeId?: string;
  /** Top-level fields changed (or proposed to change). */
  changedFields: string[];
  receipt: string;
  /** Record page (active) or Pending Inbox anchor (pending). */
  url: string;
}

export interface ArchiveResult {
  recordId: string;
  status: "archived" | "pending";
  revisionId?: string;
  pendingChangeId?: string;
  receipt: string;
  url: string;
}

export interface RestoreResult {
  recordId: string;
  status: "active";
  revisionId: string;
  receipt: string;
  url: string;
}

export interface ListInput {
  packType: string;
  /** Undefined → every status. */
  status?: RecordStatus;
  /** 1..100, default 50. */
  limit?: number;
  cursor?: string;
  /**
   * Top-level fields that must hold exactly these values (2026-12-11), e.g. `{ kind: "book" }` for
   * one kind of a pack. Same rules as search filters.
   */
  filters?: Record<string, unknown>;
}

const UPSERT_HINT = "Fix the listed fields and call upsert_record again.";

export class RecordService {
  private readonly urls: Urls;

  constructor(private readonly deps: ServiceDeps) {
    this.urls = makeUrls(deps.appUrl);
  }

  private run<T>(fn: () => Promise<Result<T>>): Promise<Result<T>> {
    return runService(this.deps.packs, fn);
  }

  // ---------------------------------------------------------------- reads

  getSchema(userId: string): Promise<Result<PackListing>>;
  getSchema(userId: string, packType: string): Promise<Result<PackSchema>>;
  getSchema(userId: string, packType?: string): Promise<Result<PackListing | PackSchema>>;
  getSchema(userId: string, packType?: string): Promise<Result<PackListing | PackSchema>> {
    return this.run<PackListing | PackSchema>(async () => {
      const { packs } = this.deps;
      if (packType === undefined) {
        const settings = await this.deps.uow.forTenant(userId, (r) => r.packSettings.listAll());
        return ok({
          packs: packs.list().map((p) => ({
            type: p.type,
            displayName: p.displayName,
            description: p.description,
            icon: p.icon,
            captureMode: settings[p.type]?.captureMode ?? p.captureMode,
            enabled: settings[p.type]?.enabled ?? true,
          })),
        });
      }
      const pack = requirePack(packs, packType);
      const setting = await this.deps.uow.forTenant(userId, (r) => r.packSettings.get(pack.type));
      return ok({
        pack_type: pack.type,
        display_name: pack.displayName,
        version: pack.version,
        schema: packs.jsonSchema(pack.type),
        capture_mode: setting?.captureMode ?? pack.captureMode,
        enabled: setting?.enabled ?? true,
        instructions: pack.skill,
        identity_fields: [...pack.identityFields],
        title_field: pack.titleField,
      });
    });
  }

  /** Record with upcast data, its pending changes and its last 5 revisions. */
  get(userId: string, id: string): Promise<Result<RecordDetail>> {
    return this.run(() =>
      this.deps.uow.forTenant(userId, async (repos) => {
        const record = await repos.records.findById(id);
        if (!record) return err(await notFound(repos, id));
        const pack = requirePack(this.deps.packs, record.packType);
        const summary = this.summary(pack, record);
        const refs = collectRecordRefs(summary.data);
        const [pendingChanges, revisions, targets, inbound] = await Promise.all([
          repos.pending.listPendingForRecord(id),
          repos.revisions.listForRecord(id, 5),
          refs.length > 0 ? repos.records.findByIds(refs.map((r) => r.recordId)) : Promise.resolve([]),
          repos.links.listInbound(record.id),
        ]);
        const reverted = await revertedRefs(repos, revisions);
        const byId = new Map(targets.map((t) => [t.id, t] as const));
        return ok({
          ...summary,
          pendingChanges,
          recentRevisions: revisions.map((r) => summarizeRevision(r, reverted)),
          related: refs.flatMap((ref) => {
            const target = byId.get(ref.recordId);
            if (!target) return [];
            const { id: tid, packType, title, status } = this.summaryOf(target);
            return [{ id: tid, packType, title, status, note: ref.note }];
          }),
          linkedFrom: {
            items: inbound.items.map(({ record: source, linkedAt }) => {
              const s = this.summaryOf(source);
              const note = collectRecordRefs(s.data).find((r) => r.recordId === record.id)?.note ?? null;
              return { id: s.id, packType: s.packType, title: s.title, note, linkedAt };
            }),
            truncated: inbound.truncated,
          },
        });
      }),
    );
  }

  /** Keyset-paginated collection listing (addition for the dashboard, M3). */
  list(
    userId: string,
    input: ListInput,
  ): Promise<Result<{ items: RecordSummary[]; nextCursor: string | null }>> {
    return this.run(async () => {
      const pack = requirePack(this.deps.packs, input.packType);
      const filterErrors = validateFilters([pack], input.filters);
      if (filterErrors.length > 0) {
        return err(
          validationFailed(filterErrors, "Filter keys must be top-level fields of the pack schema."),
        );
      }
      const filters =
        input.filters && Object.keys(input.filters).length > 0 ? (input.filters as JsonObject) : undefined;
      const page = await this.deps.uow.forTenant(userId, (r) =>
        r.records.list({
          packType: pack.type,
          status: input.status,
          limit: input.limit,
          cursor: input.cursor,
          ...(filters ? { filters } : {}),
        }),
      );
      return ok({ items: page.items.map((rec) => this.summary(pack, rec)), nextCursor: page.nextCursor });
    });
  }

  /**
   * Every active record of a pack, data upcast, newest first, without paging (2026-12-07): for
   * signal evaluation (collection attention groups, Home highlights, a future digest), which must
   * see the whole pack rather than one 100-record page. Capped at REPO_LIMITS.activeRecords;
   * `truncated` says when the pack holds more.
   */
  listActive(
    userId: string,
    packType: string,
    filters?: Record<string, unknown>,
  ): Promise<Result<{ items: RecordSummary[]; truncated: boolean }>> {
    return this.run(async () => {
      const pack = requirePack(this.deps.packs, packType);
      const filterErrors = validateFilters([pack], filters);
      if (filterErrors.length > 0) {
        return err(
          validationFailed(filterErrors, "Filter keys must be top-level fields of the pack schema."),
        );
      }
      const res = await this.deps.uow.forTenant(userId, (r) =>
        r.records.listActive({
          packType: pack.type,
          ...(filters && Object.keys(filters).length > 0 ? { filters: filters as JsonObject } : {}),
        }),
      );
      return ok({ items: res.items.map((rec) => this.summary(pack, rec)), truncated: res.truncated });
    });
  }

  /**
   * What each of these records is connected to, for a collection page: its own links in their order,
   * then the records linking to it, each once. Archived records are left out, and so is every id
   * with no connections. Three queries at most, however many records.
   */
  connections(userId: string, recordIds: readonly string[]): Promise<Result<Map<string, ConnectedRecord[]>>> {
    return this.run(() =>
      this.deps.uow.forTenant(userId, async (repos) => {
        const wanted = new Set(recordIds);
        const links = await repos.links.listTouching([...wanted]);
        const ends = links.flatMap((l) => [l.fromRecordId, l.toRecordId]);
        const found = links.length > 0 ? await repos.records.findByIds(ends) : [];
        const byId = new Map(
          found.filter((r) => r.status === "active").map((r) => [r.id, this.summaryOf(r)] as const),
        );
        const out = new Map<string, ConnectedRecord[]>();
        const add = (id: string, otherId: string, note: string | null) => {
          const other = byId.get(otherId);
          if (!other || !wanted.has(id)) return;
          const list = out.get(id) ?? [];
          if (list.some((c) => c.id === otherId)) return;
          list.push({ id: otherId, packType: other.packType, title: other.title, note });
          out.set(id, list);
        };
        const refsOf = new Map([...byId].map(([id, r]) => [id, collectRecordRefs(r.data)] as const));
        for (const [id, refs] of refsOf) for (const ref of refs) add(id, ref.recordId, ref.note);
        for (const l of links) {
          const note = refsOf.get(l.fromRecordId)?.find((r) => r.recordId === l.toRecordId)?.note ?? null;
          add(l.toRecordId, l.fromRecordId, note);
        }
        return ok(out);
      }),
    );
  }

  /** Active record count per pack (addition for the dashboard, M3). */
  countsByPack(userId: string): Promise<Result<Record<string, number>>> {
    return this.run(async () => ok(await this.deps.uow.forTenant(userId, (r) => r.records.countsByPack())));
  }

  /**
   * What the person wants every assistant to know (packs with `agentContext`; packs turned off are
   * skipped), and which of those packs hold more.
   */
  getContext(userId: string): Promise<Result<AgentContext>> {
    return this.run(async () => {
      const packs = this.deps.packs.list().filter((p) => p.agentContext !== undefined);
      return this.deps.uow.forTenant(userId, async (repos) => {
        const [settings, counts] = await Promise.all([
          repos.packSettings.listAll(),
          repos.records.countsByPack(),
        ]);
        const enabled = packs.filter((p) => settings[p.type]?.enabled ?? true);
        const found = await Promise.all(
          enabled.map(async (pack) => {
            const field = pack.agentContext?.field ?? "";
            const page = await repos.records.listActive({
              packType: pack.type,
              filters: { [field]: true },
              limit: AGENT_CONTEXT_LIMIT,
            });
            return { pack, ...page };
          }),
        );
        const items = found
          .flatMap(({ pack, items }) => items.map((r) => contextItem(pack, this.summary(pack, r))))
          .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
        return ok({
          items: items.slice(0, AGENT_CONTEXT_LIMIT),
          truncated: items.length > AGENT_CONTEXT_LIMIT || found.some((f) => f.truncated),
          searchable: found
            .map((f) => ({ packType: f.pack.type, count: (counts[f.pack.type] ?? 0) - f.items.length }))
            .filter((s) => s.count > 0),
        });
      });
    });
  }

  /** Lexical search only (ADR-12). Filter keys must be top-level schema keys. */
  search(userId: string, input: SearchInput): Promise<Result<{ records: SearchHit[] }>> {
    return this.run(async () => {
      const { packs } = this.deps;
      const pack = input.packType === undefined ? undefined : requirePack(packs, input.packType);
      const filterErrors = validateFilters(pack ? [pack] : packs.list(), input.filters);
      if (filterErrors.length > 0) {
        return err(
          validationFailed(
            filterErrors,
            "Filter keys must be top-level fields of the pack schema (see get_schema); values must be strings, numbers, booleans or arrays of them.",
          ),
        );
      }
      if (input.linkedTo !== undefined && !RECORD_ID_PATTERN.test(input.linkedTo)) {
        return err(
          validationFailed(
            [{ path: "/linked_to", code: "invalid_format", message: "linked_to must be a record id." }],
            "Pass the id of a record, from search_records or get_record.",
          ),
        );
      }
      const text = (input.query ?? input.semanticQuery ?? "").trim();
      const rows = await this.deps.uow.forTenant(userId, (r) =>
        r.records.search({
          packType: pack?.type,
          statuses: input.includeArchived ? ["active", "archived"] : ["active"],
          filters: input.filters && Object.keys(input.filters).length > 0 ? input.filters : undefined,
          text: text === "" ? undefined : text,
          limit: input.limit,
          ...(input.linkedTo !== undefined ? { linkedTo: input.linkedTo } : {}),
        }),
      );
      return ok({
        records: rows.map(({ score, ...rec }) => ({ ...this.summaryOf(rec), score })),
      });
    });
  }

  // ---------------------------------------------------------------- writes

  /** Create (no id) or merge-patch update (id), honouring capture mode, dedup and guardrails. */
  upsert(userId: string, actor: Actor, input: UpsertInput): Promise<Result<WriteResult>> {
    return this.run(async () => {
      const pack = requirePack(this.deps.packs, input.packType);
      if (!isPlainObject(input.data)) {
        return err(
          validationFailed(
            [{ path: "", code: "invalid_type", message: "data must be a JSON object.", expected: "object" }],
            UPSERT_HINT,
          ),
        );
      }
      return this.deps.uow.forTenant(userId, async (repos) => {
        const setting = await repos.packSettings.get(pack.type);
        assertAgentMayWrite(actor, pack.type, setting);
        if (input.id === undefined) return ok(await this.create(repos, actor, pack, setting, input));
        const record = await repos.records.lockById(input.id);
        if (!record) return fail(await notFound(repos, input.id));
        if (record.packType !== pack.type) {
          return fail({ code: "PACK_MISMATCH", id: record.id, expected: pack.type, actual: record.packType });
        }
        return ok(await this.update(repos, actor, pack, setting, record, input.data, input.mode));
      });
    });
  }

  /**
   * Inline edit convenience: `fieldRef` ("data.a.b") + value become the merge patch `{a: {b: value}}`
   * and go through the update path (`null` removes the key). Arrays are replaced whole.
   */
  patchField(
    userId: string,
    actor: Actor,
    id: string,
    fieldRef: string,
    value: unknown,
  ): Promise<Result<WriteResult>> {
    return this.run(async () => {
      const segments = typeof fieldRef === "string" ? fieldRefSegments(fieldRef) : null;
      if (!segments || value === undefined) {
        return err(
          validationFailed(
            [
              {
                path: "",
                code: "invalid_field_ref",
                message: `"${String(fieldRef)}" is not a field reference like "data.title" (or the value is missing).`,
              },
            ],
            "Pass a field reference of the form data.<field>[.<nested>] and a JSON value.",
          ),
        );
      }
      const patch = segments.reduceRight<unknown>((inner, key) => ({ [key]: inner }), value) as JsonObject;
      return this.deps.uow.forTenant(userId, async (repos) => {
        const record = await repos.records.lockById(id);
        if (!record) return fail(await notFound(repos, id));
        const pack = requirePack(this.deps.packs, record.packType);
        const setting = await repos.packSettings.get(pack.type);
        assertAgentMayWrite(actor, pack.type, setting);
        return ok(await this.update(repos, actor, pack, setting, record, patch, undefined));
      });
    });
  }

  /** Agent → always staged (agent_archive). User → archived directly + revision. */
  archive(userId: string, actor: Actor, id: string): Promise<Result<ArchiveResult>> {
    return this.run<ArchiveResult>(() =>
      this.deps.uow.forTenant(userId, async (repos) => {
        const record = await repos.records.lockById(id);
        if (!record) return fail(await notFound(repos, id));
        const pack = requirePack(this.deps.packs, record.packType);
        const setting = await repos.packSettings.get(pack.type);
        assertAgentMayWrite(actor, pack.type, setting);
        if (record.status === "archived") {
          return fail({ code: "INVALID_STATE", message: `Record ${id} is already archived.` });
        }
        const title = titleOf(pack, record.data, record.id);
        if (!isUser(actor)) {
          // Idempotent: an archive already waiting for this record is returned instead of duplicated.
          const pending = await stageArchive(repos, actor, record, pack.version);
          const url = this.urls.suggestions(pending.id);
          return ok({
            recordId: id,
            status: "pending" as const,
            pendingChangeId: pending.id,
            receipt: formatReceipt({
              kind: "staged",
              pack: pack.displayName,
              title,
              operation: "archive",
              pendingChangeId: pending.id,
              url,
            }),
            url,
          });
        }
        const { revision } = await changeStatus(repos, record, "archived", "archive", revisionActor(actor));
        return ok({
          recordId: id,
          status: "archived" as const,
          revisionId: revision.id,
          receipt: formatReceipt({
            kind: "saved",
            pack: pack.displayName,
            title,
            action: "archived",
            revisionId: revision.id,
            url: this.urls.history(id),
          }),
          url: this.urls.record(id),
        });
      }),
    );
  }

  /** User only: archived → active + revision. (Agents undo an archive with HistoryService.revert.) */
  restore(userId: string, actor: Actor, id: string): Promise<Result<RestoreResult>> {
    return this.run(async () => {
      if (!isUser(actor)) {
        return err({
          code: "INVALID_STATE",
          message: "Only the user can restore an archived record (agents can use revert_record).",
        });
      }
      return this.deps.uow.forTenant(userId, async (repos) => {
        const record = await repos.records.lockById(id);
        if (!record) return fail(await notFound(repos, id));
        const pack = requirePack(this.deps.packs, record.packType);
        if (record.status !== "archived") {
          return fail({ code: "INVALID_STATE", message: `Record ${id} is not archived.` });
        }
        const { revision } = await changeStatus(repos, record, "active", "restore", revisionActor(actor));
        return ok({
          recordId: id,
          status: "active" as const,
          revisionId: revision.id,
          receipt: formatReceipt({
            kind: "saved",
            pack: pack.displayName,
            title: titleOf(pack, record.data, id),
            action: "restored",
            revisionId: revision.id,
            url: this.urls.history(id),
          }),
          url: this.urls.record(id),
        });
      });
    });
  }

  // ---------------------------------------------------------------- internals

  /** Summary of a record of any pack; a pack removed from the registry shows its stored data as-is. */
  private summaryOf(record: RecordEntity): RecordSummary {
    const pack = this.deps.packs.get(record.packType);
    return pack ? this.summary(pack, record) : rawSummary(record);
  }

  private summary(pack: PackDefinition, record: RecordEntity): RecordSummary {
    const data = readData(pack, record);
    return {
      ...rawSummary(record),
      title: titleOf(pack, data, record.id),
      schemaVersion: pack.version,
      data,
    };
  }

  private async create(
    repos: TenantRepos,
    actor: Actor,
    pack: PackDefinition,
    setting: PackSetting | null,
    input: UpsertInput,
  ): Promise<WriteResult> {
    const gate = validateRecord(pack, input.data);
    if (!gate.ok) return fail(validationFailed(gate.errors, gate.hint));
    const data = gate.data;
    if (!isUser(actor)) {
      assertAgentLeavesPhotos(null, data);
      assertAgentLeavesContext(pack, null, data);
    }
    await assertRelatedTargets(repos, null, null, data);
    if (!input.allowDuplicate) {
      const identity = identityOf(pack, data);
      if (identity) {
        const candidates = await repos.records.findByIdentity(pack.type, identity);
        if (candidates.length > 0) {
          return fail({
            code: "DUPLICATE_CANDIDATE",
            candidates: candidates.map((c) => ({ id: c.id, title: titleOf(pack, c.data, c.id) })),
          });
        }
      }
    }
    const title = titleOf(pack, data, "");
    const fields = changedFields(null, data); // non-empty keys only (defaults are not news)
    const mode = isUser(actor)
      ? { mode: "auto" as const }
      : effectiveCaptureMode(pack.captureMode, setting?.captureMode ?? null, input.mode);
    const id = this.deps.ids.uuid();
    if (mode.mode === "auto") {
      const { revision } = await createRecord(
        repos,
        pack,
        { id, data },
        revisionActor(actor),
        this.deps.clock.now(),
      );
      return {
        recordId: id,
        status: "active",
        revisionId: revision.id,
        changedFields: fields,
        receipt: formatReceipt({
          kind: "saved",
          pack: pack.displayName,
          title: title || id,
          action: "created",
          revisionId: revision.id,
          url: this.urls.history(id),
        }),
        url: this.urls.record(id),
      };
    }
    // Staged create: the record id is pre-allocated now (ADR-5) and used on approval.
    const pending = await stagePending(repos, actor, {
      packType: pack.type,
      recordId: id,
      operation: "create",
      payload: data,
      schemaVersion: pack.version,
      reason: mode.reason ?? "capture_mode_suggest",
    });
    const url = this.urls.suggestions(pending.id);
    return {
      recordId: id,
      status: "pending",
      pendingChangeId: pending.id,
      changedFields: fields,
      receipt: formatReceipt({
        kind: "staged",
        pack: pack.displayName,
        title: title || id,
        operation: "create",
        pendingChangeId: pending.id,
        url,
      }),
      url,
    };
  }

  /** `record` must have been read with `lockById` in this transaction. */
  private async update(
    repos: TenantRepos,
    actor: Actor,
    pack: PackDefinition,
    setting: PackSetting | null,
    record: RecordEntity,
    patch: JsonObject,
    requested: RequestedMode | undefined,
  ): Promise<WriteResult> {
    if (record.status === "archived") {
      return fail({
        code: "INVALID_STATE",
        message: `Record ${record.id} is archived; restore it before editing.`,
      });
    }
    const prepared = prepareUpdate(pack, record, patch);
    if (!prepared.ok) return fail(validationFailed(prepared.errors, prepared.hint));
    if (!isUser(actor)) {
      assertAgentLeavesPhotos(prepared.previous, prepared.next);
      assertAgentLeavesContext(pack, prepared.previous, prepared.next);
    }
    await assertRelatedTargets(repos, record.id, prepared.previous, prepared.next);
    const title = titleOf(pack, prepared.next, record.id);
    if (!prepared.changed) {
      return {
        recordId: record.id,
        status: "active",
        changedFields: [],
        receipt: formatReceipt({
          kind: "unchanged",
          pack: pack.displayName,
          title,
          url: this.urls.record(record.id),
        }),
        url: this.urls.record(record.id),
      };
    }
    const fields = changedFields(prepared.previous, prepared.next);
    let mode: { mode: "auto" | "suggest"; reason?: PendingChangeEntity["reason"] } = { mode: "auto" };
    if (!isUser(actor)) {
      mode = effectiveCaptureMode(pack.captureMode, setting?.captureMode ?? null, requested);
      // Every assistant reads a record in the agent context, so even an addition to one waits.
      if (
        mode.mode === "auto" &&
        (!prepared.classification.additive || inAgentContext(pack, prepared.previous))
      ) {
        mode = { mode: "suggest", reason: "non_additive_update" };
      }
    }
    if (mode.mode === "auto") {
      const { revision } = await replaceData(
        repos,
        pack,
        record,
        { previous: prepared.previous, next: prepared.next, operation: "update" },
        revisionActor(actor),
        this.deps.clock.now(),
      );
      return {
        recordId: record.id,
        status: "active",
        revisionId: revision.id,
        changedFields: fields,
        receipt: formatReceipt({
          kind: "saved",
          pack: pack.displayName,
          title,
          action: "updated",
          changedFields: fields,
          revisionId: revision.id,
          url: this.urls.history(record.id),
        }),
        url: this.urls.record(record.id),
      };
    }
    const pending = await stagePending(repos, actor, {
      packType: pack.type,
      recordId: record.id,
      operation: "update",
      payload: patch, // the patch as sent: approval re-merges it onto the then-current data
      schemaVersion: pack.version,
      reason: mode.reason ?? "capture_mode_suggest",
    });
    const url = this.urls.suggestions(pending.id);
    return {
      recordId: record.id,
      status: "pending",
      pendingChangeId: pending.id,
      changedFields: fields,
      receipt: formatReceipt({
        kind: "staged",
        pack: pack.displayName,
        title: titleOf(pack, prepared.previous, record.id),
        operation: "update",
        changedFields: fields,
        pendingChangeId: pending.id,
        url,
      }),
      url,
    };
  }
}

function contextItem(pack: PackDefinition, record: RecordSummary): AgentContextItem {
  const text = (field: string | undefined) => {
    const v = field === undefined ? undefined : record.data[field];
    return typeof v === "string" && v.trim() !== "" ? v : null;
  };
  return {
    id: record.id,
    packType: record.packType,
    title: record.title,
    kind: text(pack.agentContext?.kindField),
    hasDetails: text(pack.agentContext?.detailsField) !== null,
    updatedAt: record.updatedAt,
  };
}

function rawSummary(record: RecordEntity): RecordSummary {
  return {
    id: record.id,
    packType: record.packType,
    title: record.id,
    status: record.status,
    schemaVersion: record.schemaVersion,
    data: record.data,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

/** Identity values for dedup (ADR-9): only when every identity field is a non-blank string. */
function identityOf(pack: PackDefinition, data: JsonObject): Record<string, string> | null {
  if (pack.identityFields.length === 0) return null;
  const out: Record<string, string> = {};
  for (const field of pack.identityFields) {
    const value = data[field];
    if (typeof value !== "string" || value.trim() === "") return null;
    out[field] = value;
  }
  return out;
}

function isFilterScalar(v: unknown): boolean {
  return (
    v === null ||
    typeof v === "string" ||
    typeof v === "boolean" ||
    (typeof v === "number" && Number.isFinite(v))
  );
}

/** Shallow filter validation: keys are top-level schema keys of (one of) the packs; JSON-ish values. */
function validateFilters(packs: PackDefinition[], filters: Record<string, unknown> | undefined): GateError[] {
  if (filters === undefined) return [];
  if (!isPlainObject(filters)) {
    return [
      { path: "/filters", code: "invalid_type", message: "filters must be an object.", expected: "object" },
    ];
  }
  const known = new Set(packs.flatMap((p) => Object.keys(p.schema.shape)));
  const errors: GateError[] = [];
  for (const [key, value] of Object.entries(filters)) {
    const path = `/filters/${key.replaceAll("~", "~0").replaceAll("/", "~1")}`;
    if (!known.has(key)) {
      errors.push({
        path,
        code: "unknown_filter",
        message: `"${key}" is not a top-level field of ${packs.length === 1 ? `pack "${packs[0]?.type}"` : "any pack"}.`,
        expected: [...known].sort().join(" | "),
      });
    } else if (!(isFilterScalar(value) || (Array.isArray(value) && value.every(isFilterScalar)))) {
      errors.push({
        path,
        code: "invalid_type",
        message: "Filter values must be a string, number, boolean, null or an array of those.",
      });
    }
  }
  return errors;
}
