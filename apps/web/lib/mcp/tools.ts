// MCP tool adapters (spec 04 §3, ADR-13). Pure registration: no HTTP, no auth, no env — so contract
// tests mount it on an in-memory server. Handlers only parse → call one service → format; every
// business rule (capture modes, merge, validation, dedup, revisions) lives in @core/domain services.
import type { Actor, Services } from "@core/domain";
import { CLIENT_INFO_META_KEY, type McpServer, type ServerContext } from "@modelcontextprotocol/server";
import { z } from "zod";
import { APP_ONLY_TOOL_META, RECORD_CARD_TOOL_META, supportsMcpApps } from "./apps.ts";
import { buildCardModel, CARD_META_KEY, type CardModel, previewCardSpec } from "./card-model.ts";
import {
  contextInstructions,
  formatContext,
  formatDelete,
  formatPackListing,
  formatPackSchema,
  formatRecord,
  formatResolve,
  formatResolveError,
  formatRevert,
  formatSearch,
  formatUpsert,
  internalErrorResult,
  serviceErrorResult,
  type ToolResult,
} from "./format.ts";

export interface ResolvedUser {
  /** Better Auth user id (the verified access token's `sub`). */
  userId: string;
  /** Name of the OAuth client the token was issued to; actor fallback when the MCP client sent no clientInfo. */
  oauthClientName?: string | null;
}

export interface ToolDeps {
  services: Pick<Services, "records" | "history" | "pending" | "views">;
  /**
   * The user's `allowChatApprovals` setting, loaded for THIS request after auth (see
   * `loadChatApprovalsAllowed`). `resolve_pending` is listed/callable only when it is true AND the
   * client declared MCP Apps support. Default false. (The service re-checks it authoritatively.)
   */
  chatApprovalsAllowed?: boolean;
  /** The user's pinned memories as text (see `loadPinnedContext`), added to the server instructions. */
  pinnedContext?: string | null;
  /** Public dashboard origin (receipts already carry URLs; the preview card links to it). */
  appUrl: string;
  /** Identity of the caller for this request (verified by the HTTP auth layer, or fixed in tests). */
  resolveUser: (ctx: ServerContext) => ResolvedUser | Promise<ResolvedUser>;
  /** Server-side log for unexpected exceptions (default console.error). */
  logError?: (message: string, error: unknown) => void;
}

export const TOOL_NAMES = [
  "get_context",
  "get_schema",
  "search_records",
  "get_record",
  "upsert_record",
  "delete_record",
  "revert_record",
] as const;
export const APP_ONLY_TOOL_NAMES = ["resolve_pending"] as const;

/**
 * Per-request gate input for `resolve_pending`: the user's opt-in, read through the service. Any
 * failure → false (fail closed: the tool stays hidden, approvals happen in the web Inbox).
 */
export async function loadChatApprovalsAllowed(
  services: Pick<Services, "userSettings">,
  userId: string,
): Promise<boolean> {
  const r = await services.userSettings.get(userId);
  return r.ok && r.value.allowChatApprovals;
}

/**
 * The pinned memories for this request's server instructions. Any failure → null: the connection
 * still works and get_context reports the problem.
 */
export async function loadPinnedContext(
  services: Pick<Services, "records">,
  userId: string,
): Promise<string | null> {
  const r = await services.records.getContext(userId);
  return r.ok ? contextInstructions(r.value) : null;
}

const MAX_CLIENT_NAME = 64;

/** Display-safe client name: control characters removed, whitespace collapsed, capped. */
export function sanitizeClientName(name: unknown): string | null {
  if (typeof name !== "string") return null;
  const clean = name
    .replace(/\p{Cc}+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_CLIENT_NAME);
  return clean === "" ? null : clean;
}

/** MCP clientInfo.name: per-request envelope (2026-07-28) or the initialize handshake (2025 era). */
function mcpClientName(server: McpServer, ctx: ServerContext): string | null {
  const envelope = ctx.mcpReq.envelope as Record<string, unknown> | undefined;
  const fromEnvelope = envelope?.[CLIENT_INFO_META_KEY] as { name?: unknown } | undefined;
  return sanitizeClientName(fromEnvelope?.name ?? server.server.getClientVersion()?.name);
}

const uuid = z.uuid();
const packType = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .describe('Pack type id from get_schema(), e.g. "recipes" or "relationships".');
const filterValue = z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]);

const inputs = {
  get_context: z.object({}).strict(),
  get_schema: z
    .object({
      pack_type: packType
        .optional()
        .describe("Omit to list all packs; pass a pack type to get its full write contract."),
    })
    .strict(),
  search_records: z
    .object({
      pack_type: packType.optional(),
      filters: z
        .record(z.string().min(1).max(64), filterValue)
        .optional()
        .describe(
          'Exact matches on top-level fields, e.g. {"relationship_type": "friend"}; for array fields the value must be contained, e.g. {"tags": ["vegan"]}.',
        ),
      query: z
        .string()
        .max(500)
        .optional()
        .describe("Plain words matched against all text in the record (word or substring match)."),
      semantic_query: z
        .string()
        .max(500)
        .optional()
        .describe(
          "Natural-language description; currently matched lexically like `query` (used only if query is absent).",
        ),
      limit: z.number().int().min(1).max(50).optional().describe("Max results, 1-50 (default 20)."),
      include_archived: z.boolean().optional().describe("Also return archived records (default false)."),
      linked_to: uuid
        .optional()
        .describe(
          "Only records that link to this record id in their `related` list, e.g. everything linked to a person.",
        ),
    })
    .strict(),
  get_record: z.object({ id: uuid.describe("Record id.") }).strict(),
  upsert_record: z
    .object({
      pack_type: packType,
      id: uuid.optional().describe("Omit to create. Pass an existing record id to update it."),
      data: z
        .record(z.string(), z.unknown())
        .describe(
          "Create: the complete record. Update: a JSON Merge Patch with only the fields to change (null removes a field, arrays are replaced wholesale).",
        ),
      mode: z
        .enum(["auto", "suggest"])
        .optional()
        .describe(
          '"suggest" stages the write for the user\'s approval. "auto" only when the user explicitly asked you to save it (required for packs with capture mode "explicit"); it never overrides the user\'s stricter settings.',
        ),
      allow_duplicate: z
        .boolean()
        .optional()
        .describe("Create even though a record with the same identity exists. Only after the user confirms."),
    })
    .strict(),
  delete_record: z.object({ id: uuid.describe("Record id to archive.") }).strict(),
  revert_record: z
    .object({
      id: uuid.describe("Record id."),
      revision_id: uuid
        .optional()
        .describe(
          "The revision to undo, e.g. the revision_id returned by upsert_record. Omit to undo the record's latest change.",
        ),
      discard_newer: z
        .boolean()
        .optional()
        .describe(
          "Also discard changes made after revision_id. Only after the user confirmed, following a CONFLICT result.",
        ),
    })
    .strict(),
  resolve_pending: z
    .object({
      pending_change_id: uuid,
      decision: z.enum(["approve", "reject"]),
    })
    .strict(),
};

const descriptions = {
  get_context:
    "Read what the user wants every assistant to know about them: the facts, preferences, projects and decisions they pinned. Call this once at the start of every conversation, before your first answer, whatever the topic: the user keeps this here so they do not have to repeat themselves in each AI app. Takes no arguments, returns a short list, changes nothing.",
  get_schema:
    "Discover the user's Domain Packs and their write contracts. Without arguments: lists every pack (type, name, description, capture mode, whether it is enabled). With pack_type: returns that pack's JSON Schema for `data`, its capture mode, identity fields used for duplicate detection, and the pack's instructions. Call get_schema(pack_type) before your first write to a pack and follow its instructions.",
  search_records:
    "Find existing records, e.g. before creating one (to avoid duplicates) or to answer a question. `query` matches plain words against all text in a record; `filters` match top-level fields exactly (array fields: contained values). Narrow with pack_type. Returns id, title and full data per hit, best match first. Archived records are excluded unless include_archived is true.",
  get_record:
    "Fetch one record by id: full data, changes still waiting for the user's approval (pending_changes), the last 5 revisions (recent_revisions: who changed which fields when, with revision ids usable with revert_record), the records it links to (related, with titles) and the records linking to it (linked_from).",
  upsert_record:
    'Create or update a record. Create: omit id and pass the complete record in `data`. Update: pass id and only the fields to change; `data` is a JSON Merge Patch (objects merge, null removes a field, arrays are replaced wholesale, so send the full array including existing items to append). Every write is validated against the pack schema: on failure you get `path: problem` lines; fix exactly those fields and call again. Depending on the user\'s settings a write is applied (status "active") or staged for approval in the user\'s Suggestions page (status "pending"); updates that change or remove existing values are always staged. A DUPLICATE_CANDIDATE result names the existing record: update it instead. Show the user the receipt, and keep the returned revision_id: pass it to revert_record if the user asks to undo this write.',
  delete_record:
    'Archive (soft-delete) a record. Only when the user asked to delete or remove it. Agent deletions are never applied directly: the archive is staged in the user\'s Suggestions page for approval (status "pending"). Archived records can be restored from the dashboard.',
  revert_record:
    "Undo a change to a record, restoring its state from before that change. Use ONLY when the user asks to undo, revert or restore something. Pass the revision_id returned by the upsert_record you are undoing whenever you have it; without revision_id the record's most recent change is undone, whoever made it. If it is unclear which change the user means, call get_record and confirm using recent_revisions. If revision_id is not the latest change you get CONFLICT listing the newer changes, which would be lost too: confirm with the user, then retry with discard_newer: true. Restoring earlier field values is applied immediately and is itself undoable (revert the revert to redo); a revert that would archive the record (undoing its creation) or discard newer changes may be staged for the user's approval (status \"pending\"). Changes still pending approval cannot be reverted: they are in the user's Suggestions page.",
  resolve_pending:
    "UI-only. Never call this tool yourself. Used by the record preview card when the user clicks Approve or Reject on a pending change.",
};

/** Adds the preview card model to a successful result's `_meta` (UI-only; see card-model.ts). */
function withCard(result: ToolResult, card: CardModel | null): ToolResult {
  if (!card || result.isError) return result;
  return { ...result, _meta: { ...(result._meta ?? {}), [CARD_META_KEY]: card } };
}

/**
 * Registers the 7 model-visible tools and the app-only `resolve_pending` on `server`.
 *
 * `resolve_pending` visibility: the tool carries `_meta.ui.visibility: ["app"]` and its `enabled`
 * flag is evaluated per request: the client must have declared MCP Apps support AND the user must
 * have opted in to in-chat approvals (`deps.chatApprovalsAllowed`), otherwise it is absent from
 * tools/list and uncallable. See spec 04 "Deviations (M4a)" for why this is a live check instead of
 * conditional registration, and "E2E review" for the opt-in.
 */
export function registerTools(server: McpServer, deps: ToolDeps): void {
  const { services } = deps;
  const logError = deps.logError ?? ((message, error) => console.error(message, error));

  /** Wraps a handler: unexpected exceptions are logged server-side and become a generic error. */
  function guard<A>(tool: string, fn: (args: A, ctx: ServerContext) => Promise<ToolResult>) {
    return async (args: A, ctx: ServerContext): Promise<ToolResult> => {
      try {
        return await fn(args, ctx);
      } catch (error) {
        logError(`[mcp] ${tool} failed`, error);
        return internalErrorResult();
      }
    };
  }

  async function caller(ctx: ServerContext): Promise<{ userId: string; clientName: string }> {
    const user = await deps.resolveUser(ctx);
    const clientName = mcpClientName(server, ctx) ?? sanitizeClientName(user.oauthClientName) ?? "mcp";
    return { userId: user.userId, clientName };
  }

  const agent = (clientName: string): Actor => ({ kind: "agent", detail: clientName });

  /** Same gate as resolve_pending itself: user opt-in AND an MCP Apps client on this request. */
  const canResolve = () =>
    deps.chatApprovalsAllowed === true && supportsMcpApps(server.server.getClientCapabilities());

  /**
   * Preview card for the MCP Apps host (read-only presentation: the pack's display name and card
   * spec, plus the proposed data of a pending change). Never fails the tool: on any problem the
   * result simply carries no card and the shell falls back to structuredContent.
   */
  async function loadCard(
    userId: string,
    target: { recordId: string; packType: string; pendingChangeId?: string; changedFields?: string[] },
    record?: { data: Record<string, unknown>; title: string; status: "active" | "archived"; pending: number },
  ): Promise<CardModel | null> {
    try {
      const [view, listing] = await Promise.all([
        services.views.getView(userId, target.packType),
        services.records.getSchema(userId),
      ]);
      const card = view.ok ? previewCardSpec(view.value.view) : undefined;
      const packName =
        (listing.ok ? listing.value.packs.find((p) => p.type === target.packType)?.displayName : undefined) ??
        target.packType;
      const base = {
        packType: target.packType,
        packName,
        recordId: target.recordId,
        card,
        changedFields: target.changedFields,
        appUrl: deps.appUrl,
        canResolve: canResolve(),
      };
      if (target.pendingChangeId !== undefined) {
        const list = await services.pending.list(userId, {
          status: "pending",
          packType: target.packType,
          limit: 50,
        });
        const change = list.ok ? list.value.items.find((p) => p.id === target.pendingChangeId) : undefined;
        if (!change) return null;
        return buildCardModel({
          ...base,
          status: "pending",
          operation: change.operation,
          data: change.proposedData ?? change.currentData,
          fallbackTitle: change.title,
          pendingChangeId: change.id,
        });
      }
      let current = record;
      if (!current) {
        const r = await services.records.get(userId, target.recordId);
        if (!r.ok) return null;
        current = {
          data: r.value.data,
          title: r.value.title,
          status: r.value.status,
          pending: r.value.pendingChanges.length,
        };
      }
      return buildCardModel({
        ...base,
        status: current.status,
        data: current.data,
        fallbackTitle: current.title,
        pendingCount: current.pending,
      });
    } catch (error) {
      logError("[mcp] preview card failed", error);
      return null;
    }
  }

  server.registerTool(
    "get_context",
    {
      title: "Get what to always know",
      description: descriptions.get_context,
      inputSchema: inputs.get_context,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guard("get_context", async (_args, ctx) => {
      const { userId } = await caller(ctx);
      const r = await services.records.getContext(userId);
      return r.ok ? formatContext(r.value) : serviceErrorResult(r.error);
    }),
  );

  server.registerTool(
    "get_schema",
    {
      title: "Get pack schema",
      description: descriptions.get_schema,
      inputSchema: inputs.get_schema,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guard("get_schema", async (args, ctx) => {
      const { userId } = await caller(ctx);
      if (args.pack_type === undefined) {
        const r = await services.records.getSchema(userId);
        return r.ok ? formatPackListing(r.value) : serviceErrorResult(r.error);
      }
      const r = await services.records.getSchema(userId, args.pack_type);
      return r.ok ? formatPackSchema(r.value) : serviceErrorResult(r.error);
    }),
  );

  server.registerTool(
    "search_records",
    {
      title: "Search records",
      description: descriptions.search_records,
      inputSchema: inputs.search_records,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    guard("search_records", async (args, ctx) => {
      const { userId } = await caller(ctx);
      const r = await services.records.search(userId, {
        packType: args.pack_type,
        filters: args.filters,
        query: args.query,
        semanticQuery: args.semantic_query,
        limit: args.limit,
        includeArchived: args.include_archived,
        linkedTo: args.linked_to,
      });
      return r.ok ? formatSearch(r.value.records) : serviceErrorResult(r.error);
    }),
  );

  server.registerTool(
    "get_record",
    {
      title: "Get record",
      description: descriptions.get_record,
      inputSchema: inputs.get_record,
      annotations: { readOnlyHint: true, openWorldHint: false },
      _meta: RECORD_CARD_TOOL_META,
    },
    guard("get_record", async (args, ctx) => {
      const { userId } = await caller(ctx);
      const r = await services.records.get(userId, args.id);
      if (!r.ok) return serviceErrorResult(r.error);
      const d = r.value;
      const card = await loadCard(
        userId,
        { recordId: d.id, packType: d.packType },
        { data: d.data, title: d.title, status: d.status, pending: d.pendingChanges.length },
      );
      return withCard(formatRecord(d), card);
    }),
  );

  server.registerTool(
    "upsert_record",
    {
      title: "Create or update record",
      description: descriptions.upsert_record,
      inputSchema: inputs.upsert_record,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      _meta: RECORD_CARD_TOOL_META,
    },
    guard("upsert_record", async (args, ctx) => {
      const { userId, clientName } = await caller(ctx);
      const r = await services.records.upsert(userId, agent(clientName), {
        packType: args.pack_type,
        id: args.id,
        data: args.data,
        mode: args.mode,
        allowDuplicate: args.allow_duplicate,
      });
      if (!r.ok) return serviceErrorResult(r.error);
      const card = await loadCard(userId, {
        recordId: r.value.recordId,
        packType: args.pack_type,
        pendingChangeId: r.value.status === "pending" ? r.value.pendingChangeId : undefined,
        changedFields: r.value.changedFields,
      });
      return withCard(formatUpsert(r.value), card);
    }),
  );

  server.registerTool(
    "delete_record",
    {
      title: "Archive record",
      description: descriptions.delete_record,
      inputSchema: inputs.delete_record,
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    guard("delete_record", async (args, ctx) => {
      const { userId, clientName } = await caller(ctx);
      const r = await services.records.archive(userId, agent(clientName), args.id);
      return r.ok ? formatDelete(r.value) : serviceErrorResult(r.error);
    }),
  );

  server.registerTool(
    "revert_record",
    {
      title: "Revert record change",
      description: descriptions.revert_record,
      inputSchema: inputs.revert_record,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    guard("revert_record", async (args, ctx) => {
      const { userId, clientName } = await caller(ctx);
      const r = await services.history.revert(userId, agent(clientName), {
        recordId: args.id,
        revisionId: args.revision_id,
        discardNewer: args.discard_newer,
      });
      return r.ok ? formatRevert(r.value) : serviceErrorResult(r.error);
    }),
  );

  const resolvePending = server.registerTool(
    "resolve_pending",
    {
      title: "Resolve pending change (UI only)",
      description: descriptions.resolve_pending,
      inputSchema: inputs.resolve_pending,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
      _meta: APP_ONLY_TOOL_META,
    },
    guard("resolve_pending", async (args, ctx) => {
      const { userId, clientName } = await caller(ctx);
      // Card-originated (host-enforced app-only visibility), but the server cannot prove a human
      // clicked, so the caller stays an agent; "<client> via:app" makes it auditable (spec 04 §3.1).
      const actor: Actor = { kind: "agent", detail: `${clientName} via:app` };
      const r = await services.pending.resolve(userId, actor, args.pending_change_id, args.decision);
      return r.ok ? formatResolve(r.value) : formatResolveError(args.pending_change_id, r.error);
    }),
  );
  enableOnlyForMcpAppsClients(server, resolvePending, deps.chatApprovalsAllowed === true);
}

/**
 * Makes a registered tool's `enabled` flag a live check of the CURRENT request's client
 * capabilities (and the user's opt-in, fixed for the request). The SDK filters tools/list by
 * `enabled` and rejects tools/call of a disabled tool, and it exposes the capabilities per request
 * on both protocol eras (2025: from initialize; 2026-07-28: from each request's `_meta` envelope).
 */
function enableOnlyForMcpAppsClients(
  server: McpServer,
  tool: { enabled: boolean },
  userOptedIn: boolean,
): void {
  Object.defineProperty(tool, "enabled", {
    configurable: true,
    enumerable: true,
    get: () => userOptedIn && supportsMcpApps(server.server.getClientCapabilities()),
    set: () => {
      // Ignore enable()/disable(): visibility is decided by the client's capabilities only.
    },
  });
}
