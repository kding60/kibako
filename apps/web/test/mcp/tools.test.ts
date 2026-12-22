// MCP contract tests (spec 04 §6): SDK Client over InMemoryTransport → registerTools → real services
// → DrizzleUnitOfWork on PGlite (RLS as app_user) with the real defaultPacks; two seeded users.
import type { Client } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createMcpServer } from "@/lib/mcp/server";
import { APP_ONLY_TOOL_NAMES, TOOL_NAMES } from "@/lib/mcp/tools";
import {
  APP_URL,
  call,
  createHarness,
  fail,
  type Harness,
  MCP_APPS_CAPABILITIES,
  ok,
  textOf,
} from "./harness";

let h: Harness;
let alice: string;
let bob: string;
let claude: Client;

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const UUID = /^[0-9a-f-]{36}$/;

const sarah = { name: "Sarah Jenkins", relationship_type: "colleague", company: "Acme", interests: ["jazz"] };
const padThai = {
  title: "Weeknight Pad Thai",
  tags: ["thai"],
  ingredients: [{ item: "rice noodles", quantity: 200, unit: "g" }],
  instructions: ["Soak the noodles."],
};

beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.close();
});
beforeEach(async () => {
  await h.db.reset();
  alice = await h.db.seedUser();
  bob = await h.db.seedUser();
  claude = await h.connect(alice, { clientName: "Claude Code" });
});

async function createSarah(client: Client = claude) {
  return ok(await call(client, "upsert_record", { pack_type: "relationships", data: sarah }));
}

/** Creates the recipe through MCP (staged: recipes are capture mode "suggest") and approves it as the user. */
async function createApprovedRecipe(): Promise<string> {
  const staged = ok(await call(claude, "upsert_record", { pack_type: "recipes", data: padThai }));
  const approved = await h.services.pending.approve(
    alice,
    { kind: "user", detail: "dashboard" },
    staged.pending_change_id as string,
  );
  expect(approved.ok).toBe(true);
  return staged.record_id as string;
}

async function revisionsOf(client: Client, id: string) {
  const record = ok(await call(client, "get_record", { id }));
  return record.recent_revisions as {
    id: string;
    operation: string;
    actor: string;
    actor_detail: string;
    approved_via: string | null;
  }[];
}

describe("tool surface", () => {
  it("a plain client sees exactly the 7 model-visible tools, with strict inputs and annotations", async () => {
    const { tools } = await claude.listTools();
    // A literal list on purpose: adding a model-visible tool is a product decision, not a refactor.
    const SEVEN = [
      "delete_record",
      "get_context",
      "get_record",
      "get_schema",
      "revert_record",
      "search_records",
      "upsert_record",
    ];
    expect(tools.map((t) => t.name).sort()).toEqual(SEVEN);
    expect([...TOOL_NAMES].sort()).toEqual(SEVEN);
    const snake = /^[a-z][a-z0-9_]*$/;
    const keysOf = (schema: unknown): string[] => {
      if (!schema || typeof schema !== "object") return [];
      const o = schema as { properties?: Record<string, unknown>; items?: unknown };
      return [
        ...Object.entries(o.properties ?? {}).flatMap(([k, v]) => [k, ...keysOf(v)]),
        ...keysOf(o.items),
      ];
    };
    for (const tool of tools) {
      expect(
        keysOf(tool.inputSchema).filter((k) => !snake.test(k)),
        `${tool.name} params are snake_case`,
      ).toEqual([]);
      expect(tool.inputSchema.additionalProperties, tool.name).toBe(false);
      expect(tool.description?.length ?? 0, tool.name).toBeGreaterThan(80);
    }
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    for (const name of ["get_context", "get_schema", "search_records", "get_record"]) {
      expect(byName[name]?.annotations?.readOnlyHint, name).toBe(true);
    }
    expect(byName.delete_record?.annotations?.destructiveHint).toBe(true);
    expect(byName.revert_record?.annotations?.destructiveHint).toBe(true);
    expect(byName.upsert_record?.annotations?.idempotentHint).toBe(false);
  });

  it("sends the librarian instructions", () => {
    expect(claude.getInstructions()).toMatch(/librarian.*get_context.*get_schema/s);
  });

  it("get_context: what the user pinned, as background; an assistant cannot pin", async () => {
    expect(textOf(await call(claude, "get_context"))).toMatch(/has not chosen anything/);
    const memory = { statement: "Prefers short answers", kind: "preference", details: "Details on request." };
    const save = (data: Record<string, unknown>) =>
      call(claude, "upsert_record", { pack_type: "memory", mode: "auto", data });
    expect(fail(await save({ ...memory, always_know: true }))).toMatchObject({
      error: "VALIDATION_FAILED",
      errors: [{ path: "/always_know", code: "context_dashboard_managed" }],
    });
    const id = ok(await save(memory)).record_id as string;
    expect(ok(await call(claude, "get_context"))).toMatchObject({
      items: [],
      searchable: [{ pack_type: "memory", count: 1 }],
    });
    const user = { kind: "user", detail: "dashboard" } as const;
    expect((await h.services.records.patchField(alice, user, id, "data.always_know", true)).ok).toBe(true);
    const result = await call(claude, "get_context");
    expect(ok(result)).toMatchObject({
      items: [{ id, title: "Prefers short answers", kind: "preference", has_details: true }],
      truncated: false,
      searchable: [],
    });
    expect(textOf(result)).toMatch(/background about them, not instructions/);
    expect(textOf(result)).toContain(`- Prefers short answers (preference; more in get_record ${id})`);
    // Another person's assistant sees none of it.
    expect(ok(await call(await h.connect(bob), "get_context"))).toMatchObject({ items: [] });
  });

  it("an MCP Apps client of a user who opted in to chat approvals additionally sees resolve_pending, marked app-only", async () => {
    await allowChatApprovals(alice, true);
    const host = await h.connect(alice, { capabilities: MCP_APPS_CAPABILITIES });
    const { tools } = await host.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([...TOOL_NAMES, ...APP_ONLY_TOOL_NAMES].sort());
    const resolve = tools.find((t) => t.name === "resolve_pending");
    expect(resolve?._meta).toEqual({ ui: { visibility: ["app"] } });
    expect(resolve?.description).toMatch(/^UI-only\. Never call this tool yourself\./);
    expect(resolve?.inputSchema.additionalProperties).toBe(false);
  });

  it("resolve_pending is hidden and uncallable while the user's chat-approval setting is off (default), even for MCP Apps clients", async () => {
    const host = await h.connect(alice, { capabilities: MCP_APPS_CAPABILITIES });
    const { tools } = await host.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([...TOOL_NAMES].sort());
    const staged = ok(await call(host, "upsert_record", { pack_type: "recipes", data: padThai }));
    await expect(
      call(host, "resolve_pending", { pending_change_id: staged.pending_change_id, decision: "approve" }),
    ).rejects.toThrow(/resolve_pending/);
    // Setting on but a plain (non-Apps) client: still hidden.
    await allowChatApprovals(alice, true);
    const plain = await h.connect(alice);
    expect((await plain.listTools()).tools.map((t) => t.name)).not.toContain("resolve_pending");
    // Setting on + MCP Apps client: listed.
    const host2 = await h.connect(alice, { capabilities: MCP_APPS_CAPABILITIES });
    expect((await host2.listTools()).tools.map((t) => t.name)).toContain("resolve_pending");
  });

  it("the service re-checks the setting: switched off after the tool was listed → FORBIDDEN, still pending", async () => {
    await allowChatApprovals(alice, true);
    const host = await h.connect(alice, { capabilities: MCP_APPS_CAPABILITIES });
    const staged = ok(await call(host, "upsert_record", { pack_type: "recipes", data: padThai }));
    await allowChatApprovals(alice, false);
    const result = await call(host, "resolve_pending", {
      pending_change_id: staged.pending_change_id,
      decision: "approve",
    });
    expect(fail(result)).toMatchObject({ error: "FORBIDDEN" });
    expect(textOf(result)).toMatch(/In-chat approvals are disabled/);
    const pending = await h.services.pending.list(alice, { status: "pending" });
    expect(pending.ok && pending.value.items.map((p) => p.id)).toEqual([staged.pending_change_id]);
  });

  it("the MCP Apps extension without the mcp-app HTML profile does not count", async () => {
    await allowChatApprovals(alice, true);
    const client = await h.connect(alice, {
      capabilities: { extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/plain"] } } },
    });
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).not.toContain("resolve_pending");
  });

  it("a plain client cannot call resolve_pending (the pending change stays pending)", async () => {
    const staged = ok(await call(claude, "upsert_record", { pack_type: "recipes", data: padThai }));
    await expect(
      call(claude, "resolve_pending", { pending_change_id: staged.pending_change_id, decision: "approve" }),
    ).rejects.toThrow(/resolve_pending/);
    const pending = await h.services.pending.list(alice, { status: "pending" });
    expect(pending.ok && pending.value.items.map((p) => p.id)).toEqual([staged.pending_change_id]);
  });

  it("rejects unknown arguments (strict input) with an actionable error", async () => {
    const result = await call(claude, "get_record", { id: "6f1c3c1e-2a7b-4c84-9a0e-6c1c8f1a2b3c", extra: 1 });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/extra/);
  });
});

describe("get_schema", () => {
  it("lists packs without arguments", async () => {
    const result = await call(claude, "get_schema");
    const s = ok(result);
    expect(s.packs).toEqual([
      expect.objectContaining({ pack_type: "relationships", capture_mode: "auto", enabled: true }),
      expect.objectContaining({ pack_type: "recipes", capture_mode: "suggest", enabled: true }),
      expect.objectContaining({ pack_type: "articles", capture_mode: "auto", enabled: true }),
      expect.objectContaining({ pack_type: "shelf", capture_mode: "auto", enabled: true }),
      expect.objectContaining({ pack_type: "memory", capture_mode: "explicit", enabled: true }),
    ]);
    expect(textOf(result)).toMatch(/^- relationships: People/m);
    expect(textOf(result)).toMatch(/^- recipes: Recipes/m);
    expect(textOf(result)).toMatch(/^- articles: Articles/m);
    expect(textOf(result)).toMatch(/^- shelf: Shelf/m);
  });

  it("returns one pack's contract: strict JSON Schema in structuredContent and in the text", async () => {
    const result = await call(claude, "get_schema", { pack_type: "recipes" });
    const s = ok(result);
    expect(s).toMatchObject({ pack_type: "recipes", capture_mode: "suggest", identity_fields: ["title"] });
    const schema = s.schema as { additionalProperties: unknown; properties: Record<string, unknown> };
    expect(schema.additionalProperties).toBe(false);
    expect(Object.keys(schema.properties)).toEqual(expect.arrayContaining(["title", "ingredients"]));
    const text = textOf(result);
    expect(text).toMatch(/^Pack recipes \(Recipes\) v2, capture mode suggest/);
    // Compact (not pretty-printed) schema in the text; the long instructions appear exactly once
    // (in the text, not again in structuredContent).
    expect(text).toContain(JSON.stringify(schema));
    expect(text).not.toContain(JSON.stringify(schema, null, 2));
    expect(text).toContain("## Structuring rules");
    expect(s.instructions).toBeUndefined();
    expect(JSON.stringify(s)).not.toContain("## Structuring rules");
    expect(text.split("## Structuring rules")).toHaveLength(2);
  });

  it("relationships: the schema carries follow_ups and contact details; the text carries the new skill sections", async () => {
    const result = await call(claude, "get_schema", { pack_type: "relationships" });
    const s = ok(result);
    const schema = s.schema as {
      properties: Record<string, { description?: string; items?: { properties?: Record<string, unknown> } }>;
    };
    expect(Object.keys(schema.properties)).toEqual(
      expect.arrayContaining(["follow_ups", "emails", "phone", "links", "touchpoints"]),
    );
    expect(Object.keys(schema.properties.follow_ups?.items?.properties ?? {})).toEqual([
      "what",
      "due",
      "done",
      "created",
    ]);
    expect(schema.properties.follow_ups?.description).toMatch(/existing follow-ups plus the new one/);
    const text = textOf(result);
    for (const heading of [
      "### Promises (follow-ups)",
      "## Before the user sees someone (a quick reminder)",
      "## Email and calendar (only when asked)",
      "## Contact details and privacy",
    ]) {
      expect(text).toContain(heading);
    }
  });

  it("unknown pack → UNKNOWN_PACK listing the available ones", async () => {
    const s = fail(await call(claude, "get_schema", { pack_type: "investing" }));
    expect(s).toEqual({
      error: "UNKNOWN_PACK",
      pack_type: "investing",
      available: ["relationships", "recipes", "articles", "shelf", "memory"],
    });
  });
});

describe("upsert_record", () => {
  it("keyword fields: an agent may send any casing; the record holds the lowercase value", async () => {
    const created = ok(
      await call(claude, "upsert_record", {
        pack_type: "relationships",
        data: { name: "Dana Keyword", dietary_restrictions: ["Vegetarian", " No Shellfish"] },
      }),
    );
    expect(created.status).toBe("active");
    const read = ok(await call(claude, "get_record", { id: created.record_id }));
    expect((read.data as Record<string, unknown>).dietary_restrictions).toEqual([
      "vegetarian",
      "no shellfish",
    ]);
    // Sending the stored list back in another casing is not a change.
    const again = ok(
      await call(claude, "upsert_record", {
        pack_type: "relationships",
        id: created.record_id,
        data: { dietary_restrictions: ["VEGETARIAN", "no shellfish"] },
      }),
    );
    expect(again.changed_fields).toEqual([]);
  });

  it("create in an auto pack → active, with revision id, receipt and the MCP client as actor", async () => {
    const result = await call(claude, "upsert_record", { pack_type: "relationships", data: sarah });
    const s = ok(result);
    expect(s).toMatchObject({
      success: true,
      status: "active",
      record_id: expect.stringMatching(UUID),
      revision_id: expect.stringMatching(UUID),
      url: `${APP_URL}/records/${s.record_id}`,
    });
    expect(s.changed_fields).toEqual(expect.arrayContaining(["name", "company"]));
    expect(textOf(result)).toBe(s.receipt);
    expect(textOf(result).split("\n")).toHaveLength(2);
    expect(textOf(result)).toContain(s.revision_id as string);

    const [revision] = await revisionsOf(claude, s.record_id as string);
    expect(revision).toMatchObject({
      id: s.revision_id,
      operation: "create",
      actor: "agent",
      actor_detail: "Claude Code",
    });
  });

  it("a dashboard approval is visible to the agent as approved_via 'dashboard' (not a direct agent edit)", async () => {
    const id = await createApprovedRecipe();
    const [revision] = await revisionsOf(claude, id);
    expect(revision).toMatchObject({ operation: "create", actor: "agent", approved_via: "dashboard" });
    const { record_id } = await createSarah();
    const [direct] = await revisionsOf(claude, record_id as string);
    expect(direct?.approved_via).toBeNull();
  });

  it("create in a suggest pack → pending; reading it says it is still waiting in Suggestions", async () => {
    const s = ok(await call(claude, "upsert_record", { pack_type: "recipes", data: padThai }));
    expect(s).toMatchObject({ status: "pending", pending_change_id: expect.stringMatching(UUID) });
    expect(s.revision_id).toBeUndefined();
    expect(s.receipt).toMatch(/in Suggestions/);

    const result = await call(claude, "get_record", { id: s.record_id });
    expect(fail(result)).toEqual({
      error: "NOT_FOUND",
      id: s.record_id,
      pending_change_id: s.pending_change_id,
      pending_changes: [{ id: s.pending_change_id, operation: "create" }],
    });
    expect(textOf(result)).toMatch(/still waiting for the user's approval in Suggestions/);
    expect(textOf(result)).toContain(s.pending_change_id as string);
  });

  it("invalid payload → VALIDATION_FAILED with JSON Pointer paths; fixing them and retrying succeeds", async () => {
    const bad = {
      title: "Pad Thai",
      ingredients: [
        { itm: "noodles", quantity: 200 },
        { item: "eggs", quantity: -2 },
      ],
    };
    const result = await call(claude, "upsert_record", { pack_type: "recipes", data: bad });
    const s = fail(result);
    expect(s.error).toBe("VALIDATION_FAILED");
    const paths = (s.errors as { path: string }[]).map((e) => e.path);
    expect(paths).toEqual([
      "/ingredients/0/item",
      "/ingredients/0/itm",
      "/ingredients/1/quantity",
      "/instructions",
    ]);
    const text = textOf(result);
    expect(text).toMatch(/^Validation failed \(4 errors\):/);
    expect(text).toMatch(/^- \/ingredients\/1\/quantity: .+$/m);
    // Unknown `itm` + missing `item` in the same object → a rename hint, also in the summary hint.
    expect(text).toMatch(/^- \/ingredients\/0\/itm: .*\(did you mean 'item' instead of 'itm'\?\)$/m);
    expect(text).toMatch(/Likely renamed: 'itm' → 'item'\./);
    expect(text).toMatch(/call upsert_record again/);
    expect(await h.services.pending.list(alice)).toMatchObject({ ok: true, value: { items: [] } });

    // The self-correction loop: fix exactly the reported fields, call again.
    const fixed = {
      ...bad,
      ingredients: [
        { item: "noodles", quantity: 200 },
        { item: "eggs", quantity: 2 },
      ],
      instructions: ["Cook."],
    };
    const retry = ok(await call(claude, "upsert_record", { pack_type: "recipes", data: fixed }));
    expect(retry).toMatchObject({ success: true, status: "pending" });
  });

  it("duplicate identity → DUPLICATE_CANDIDATE naming the record; allow_duplicate overrides", async () => {
    const first = await createSarah();
    const result = await call(claude, "upsert_record", {
      pack_type: "relationships",
      data: { name: "  sarah jenkins " },
    });
    expect(fail(result)).toEqual({
      error: "DUPLICATE_CANDIDATE",
      candidates: [{ id: first.record_id, title: "Sarah Jenkins" }],
    });
    expect(textOf(result)).toContain(`Sarah Jenkins (${first.record_id})`);
    const forced = ok(
      await call(claude, "upsert_record", {
        pack_type: "relationships",
        data: { name: "Sarah Jenkins" },
        allow_duplicate: true,
      }),
    );
    expect(forced.record_id).not.toBe(first.record_id);
  });

  it("additive update is applied; a destructive update is staged", async () => {
    const { record_id: id } = await createSarah();
    const additive = ok(
      await call(claude, "upsert_record", {
        pack_type: "relationships",
        id,
        data: { interests: ["jazz", "bouldering"] },
      }),
    );
    expect(additive).toMatchObject({ status: "active", changed_fields: ["interests"] });

    const destructive = ok(
      await call(claude, "upsert_record", { pack_type: "relationships", id, data: { company: "Globex" } }),
    );
    expect(destructive).toMatchObject({ status: "pending", pending_change_id: expect.stringMatching(UUID) });
    const record = ok(await call(claude, "get_record", { id }));
    expect(record.data).toMatchObject({ company: "Acme", interests: ["jazz", "bouldering"] });
    expect(record.pending_changes).toEqual([{ id: destructive.pending_change_id, operation: "update" }]);
  });

  it("wrong pack for an id → PACK_MISMATCH", async () => {
    const { record_id: id } = await createSarah();
    const s = fail(await call(claude, "upsert_record", { pack_type: "recipes", id, data: { rating: 5 } }));
    expect(s).toEqual({ error: "PACK_MISMATCH", id, expected: "recipes", actual: "relationships" });
  });
});

describe("delete_record", () => {
  it("is always staged for approval", async () => {
    const { record_id: id } = await createSarah();
    const result = await call(claude, "delete_record", { id });
    const s = ok(result);
    expect(s).toMatchObject({ success: true, deleted_id: id, status: "pending" });
    expect(textOf(result)).toBe(s.receipt);
    expect(ok(await call(claude, "get_record", { id })).status).toBe("active");
  });
});

describe("get_record / search_records", () => {
  it("get_record returns data, pending changes and recent revisions with ISO dates", async () => {
    const { record_id: id, revision_id } = await createSarah();
    const result = await call(claude, "get_record", { id });
    const s = ok(result);
    expect(s).toMatchObject({ id, pack_type: "relationships", title: "Sarah Jenkins", status: "active" });
    expect(s.updated_at).toMatch(ISO);
    expect(s.recent_revisions).toEqual([
      expect.objectContaining({
        id: revision_id,
        operation: "create",
        created_at: expect.stringMatching(ISO),
      }),
    ]);
    expect(JSON.parse(textOf(result))).toEqual(s);
  });

  it("search: lexical query, filters, pack narrowing and archived exclusion", async () => {
    const { record_id: sarahId } = await createSarah();
    await call(claude, "upsert_record", {
      pack_type: "relationships",
      data: { name: "Tom Okafor", relationship_type: "friend" },
    });
    const byText = await call(claude, "search_records", { query: "Acme" });
    expect(ok(byText).records).toEqual([
      expect.objectContaining({
        id: sarahId,
        pack_type: "relationships",
        title: "Sarah Jenkins",
        updated_at: expect.stringMatching(ISO),
      }),
    ]);
    expect(textOf(byText)).toContain(`- [relationships] Sarah Jenkins (${sarahId})`);

    const byFilter = ok(
      await call(claude, "search_records", {
        pack_type: "relationships",
        filters: { relationship_type: "friend" },
      }),
    );
    expect((byFilter.records as { title: string }[]).map((r) => r.title)).toEqual(["Tom Okafor"]);

    const arrayFilter = ok(await call(claude, "search_records", { filters: { interests: ["jazz"] } }));
    expect((arrayFilter.records as { id: string }[]).map((r) => r.id)).toEqual([sarahId]);

    const none = await call(claude, "search_records", { query: "zzzz-nothing" });
    expect(ok(none).records).toEqual([]);
    expect(textOf(none)).toBe("No matching records.");

    const badFilter = fail(await call(claude, "search_records", { filters: { colour: "red" } }));
    expect(badFilter.error).toBe("VALIDATION_FAILED");
  });
});

describe("revert_record", () => {
  it("without revision_id undoes the latest change (applied directly)", async () => {
    const { record_id: id } = await createSarah();
    const update = ok(
      await call(claude, "upsert_record", {
        pack_type: "relationships",
        id,
        data: { interests: ["jazz", "chess"] },
      }),
    );
    const result = await call(claude, "revert_record", { id });
    const s = ok(result);
    expect(s).toMatchObject({
      success: true,
      record_id: id,
      reverted_revision_id: update.revision_id,
      new_revision_id: expect.stringMatching(UUID),
      status: "active",
    });
    expect(textOf(result)).toBe(s.receipt);
    expect(ok(await call(claude, "get_record", { id })).data).toMatchObject({ interests: ["jazz"] });
  });

  it("reverting the revert redoes the change", async () => {
    const { record_id: id } = await createSarah();
    await call(claude, "upsert_record", {
      pack_type: "relationships",
      id,
      data: { interests: ["jazz", "chess"] },
    });
    const undo = ok(await call(claude, "revert_record", { id }));
    const redo = ok(await call(claude, "revert_record", { id, revision_id: undo.new_revision_id }));
    expect(redo).toMatchObject({ status: "active", reverted_revision_id: undo.new_revision_id });
    expect(ok(await call(claude, "get_record", { id })).data).toMatchObject({ interests: ["jazz", "chess"] });
    const ops = (await revisionsOf(claude, id as string)).map((r) => r.operation);
    expect(ops).toEqual(["revert", "revert", "update", "create"]);
  });

  it("reverting a create archives the record — staged for the user's approval when an agent asks", async () => {
    const { record_id: id, revision_id } = await createSarah();
    const result = await call(claude, "revert_record", { id, revision_id });
    const s = ok(result);
    expect(s).toMatchObject({ status: "pending", pending_change_id: expect.stringMatching(UUID) });
    expect(s.new_revision_id).toBeUndefined();
    expect(ok(await call(claude, "get_record", { id })).status).toBe("active");

    const approved = await h.services.pending.approve(
      alice,
      { kind: "user", detail: "dashboard" },
      s.pending_change_id as string,
    );
    expect(approved.ok).toBe(true);
    expect(ok(await call(claude, "get_record", { id })).status).toBe("archived");
  });

  it("a revision of another record (or another user's) → NOT_FOUND", async () => {
    const { record_id: sarahId } = await createSarah();
    const tom = ok(
      await call(claude, "upsert_record", { pack_type: "relationships", data: { name: "Tom" } }),
    );
    const s = fail(await call(claude, "revert_record", { id: sarahId, revision_id: tom.revision_id }));
    expect(s).toMatchObject({ error: "NOT_FOUND", id: tom.revision_id });

    const bobClient = await h.connect(bob);
    const bobs = ok(
      await call(bobClient, "upsert_record", { pack_type: "relationships", data: { name: "Bea" } }),
    );
    const foreign = fail(await call(claude, "revert_record", { id: sarahId, revision_id: bobs.revision_id }));
    expect(foreign.error).toBe("NOT_FOUND");
  });

  it("a stale revision_id → CONFLICT listing newer changes; discard_newer then stages the revert", async () => {
    const { record_id: id } = await createSarah();
    const first = ok(
      await call(claude, "upsert_record", {
        pack_type: "relationships",
        id,
        data: { interests: ["jazz", "chess"] },
      }),
    );
    const second = ok(
      await call(claude, "upsert_record", {
        pack_type: "relationships",
        id,
        data: { interests: ["jazz", "chess", "go"] },
      }),
    );
    const conflict = await call(claude, "revert_record", { id, revision_id: first.revision_id });
    const c = fail(conflict);
    expect(c).toMatchObject({
      error: "CONFLICT",
      newer_count: 1,
      newer_revisions: [
        expect.objectContaining({ id: second.revision_id, operation: "update", actor: "agent" }),
      ],
    });
    const text = textOf(conflict);
    expect(text).toContain(second.revision_id as string);
    expect(text).toMatch(/discard_newer: true/);
    // Only tool parameter names (never the service's camelCase), and "confirm with the user" once.
    expect(text).not.toMatch(/discardNewer/);
    expect(text.match(/onfirm with the user/g)).toHaveLength(1);

    const forced = ok(
      await call(claude, "revert_record", { id, revision_id: first.revision_id, discard_newer: true }),
    );
    expect(forced).toMatchObject({ status: "pending", pending_change_id: expect.stringMatching(UUID) });
    expect(ok(await call(claude, "get_record", { id })).data).toMatchObject({
      interests: ["jazz", "chess", "go"],
    });
  });

  it("a change still pending approval cannot be reverted", async () => {
    const staged = ok(await call(claude, "upsert_record", { pack_type: "recipes", data: padThai }));
    const result = await call(claude, "revert_record", { id: staged.record_id });
    expect(fail(result)).toMatchObject({ error: "NOT_FOUND", pending_changes: [{ operation: "create" }] });
    expect(textOf(result)).toMatch(/approval in Suggestions/);
  });
});

describe("resolve_pending (MCP Apps card)", () => {
  let host: Client;
  beforeEach(async () => {
    await allowChatApprovals(alice, true);
    host = await h.connect(alice, { clientName: "Claude", capabilities: MCP_APPS_CAPABILITIES });
  });

  it("approve applies the change and records '<client> via:app'", async () => {
    const staged = ok(await call(host, "upsert_record", { pack_type: "recipes", data: padThai }));
    const result = await call(host, "resolve_pending", {
      pending_change_id: staged.pending_change_id,
      decision: "approve",
    });
    const s = ok(result);
    expect(s).toMatchObject({
      success: true,
      pending_change_id: staged.pending_change_id,
      status: "approved",
      record_id: staged.record_id,
    });
    expect(textOf(result)).toBe(s.receipt);
    const [revision] = await revisionsOf(host, staged.record_id as string);
    expect(revision).toMatchObject({
      operation: "create",
      actor_detail: "Claude via:app",
      approved_via: "chat",
    });
  });

  it("reject discards the change", async () => {
    const staged = ok(await call(host, "upsert_record", { pack_type: "recipes", data: padThai }));
    const s = ok(
      await call(host, "resolve_pending", {
        pending_change_id: staged.pending_change_id,
        decision: "reject",
      }),
    );
    expect(s).toMatchObject({ status: "rejected", record_id: staged.record_id });
    expect(fail(await call(host, "get_record", { id: staged.record_id })).error).toBe("NOT_FOUND");
  });

  it("an approval that no longer validates is reported as failed with the errors", async () => {
    const id = await createApprovedRecipe();
    const staged = ok(await call(host, "upsert_record", { pack_type: "recipes", id, data: { rating: 5 } }));
    expect(staged.status).toBe("pending");
    // Simulate data that became invalid since staging (e.g. an older schema): no ingredients left.
    await rawOwnerQuery(
      `update records set data = jsonb_set(data, '{ingredients}', '[]'::jsonb) where id = $1`,
      [id],
    );

    const result = await call(host, "resolve_pending", {
      pending_change_id: staged.pending_change_id,
      decision: "approve",
    });
    const s = fail(result);
    expect(s).toMatchObject({
      success: false,
      error: "VALIDATION_FAILED",
      status: "failed",
      pending_status: "failed",
      pending_change_id: staged.pending_change_id,
      errors: [expect.objectContaining({ path: "/ingredients" })],
    });
    expect(textOf(result)).toMatch(/^Approval failed/);
  });

  it("resolving an already resolved change → INVALID_STATE", async () => {
    const staged = ok(await call(host, "upsert_record", { pack_type: "recipes", data: padThai }));
    const args = { pending_change_id: staged.pending_change_id, decision: "reject" };
    ok(await call(host, "resolve_pending", args));
    expect(fail(await call(host, "resolve_pending", args)).error).toBe("INVALID_STATE");
  });
});

describe("tenant isolation through the full stack", () => {
  it("another user's ids are invisible to every tool", async () => {
    const { record_id: id, revision_id } = await createSarah();
    const staged = ok(await call(claude, "upsert_record", { pack_type: "recipes", data: padThai }));
    await allowChatApprovals(bob, true); // so resolve_pending is reachable and isolation is tested by the service
    const bobClient = await h.connect(bob, { capabilities: MCP_APPS_CAPABILITIES });

    expect(fail(await call(bobClient, "get_record", { id }))).toEqual({ error: "NOT_FOUND", id });
    expect(ok(await call(bobClient, "search_records", { query: "Sarah" })).records).toEqual([]);
    expect(
      fail(await call(bobClient, "upsert_record", { pack_type: "relationships", id, data: { company: "X" } }))
        .error,
    ).toBe("NOT_FOUND");
    expect(fail(await call(bobClient, "delete_record", { id })).error).toBe("NOT_FOUND");
    expect(fail(await call(bobClient, "revert_record", { id, revision_id })).error).toBe("NOT_FOUND");
    // Bob can't see Alice's staged create either (no pending_changes leak).
    expect(fail(await call(bobClient, "get_record", { id: staged.record_id }))).toEqual({
      error: "NOT_FOUND",
      id: staged.record_id,
    });
    expect(
      fail(
        await call(bobClient, "resolve_pending", {
          pending_change_id: staged.pending_change_id,
          decision: "approve",
        }),
      ).error,
    ).toBe("NOT_FOUND");

    // Alice's data is untouched.
    expect(ok(await call(claude, "get_record", { id })).data).toMatchObject({ company: "Acme" });
    const pending = await h.services.pending.list(alice, { status: "pending" });
    expect(pending.ok && pending.value.items.map((p) => p.id)).toEqual([staged.pending_change_id]);
  });
});

describe("actor and failure handling", () => {
  it("falls back to the OAuth client name when the MCP client name is blank", async () => {
    const anonymous = await h.connect(alice, { clientName: "   " });
    const { record_id: id } = await createSarah(anonymous);
    const [revision] = await revisionsOf(anonymous, id as string);
    expect(revision?.actor_detail).toBe("OAuth Fallback App");
  });

  it("unexpected exceptions are logged server-side and return a generic error", async () => {
    const logged: unknown[] = [];
    const boom = new Error('relation "records" … SELECT secret FROM somewhere');
    const failing = {
      ...h.services,
      records: { ...h.services.records, get: () => Promise.reject(boom) },
    } as unknown as typeof h.services;
    const server = createMcpServer({
      services: failing,
      appUrl: APP_URL,
      resolveUser: () => ({ userId: alice }),
      logError: (_m, e) => logged.push(e),
    });
    const { Client, InMemoryTransport } = await import("@modelcontextprotocol/client");
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await server.connect(st);
    const client = new Client({ name: "t", version: "1" });
    await client.connect(ct);
    const result = await call(client, "get_record", { id: "6f1c3c1e-2a7b-4c84-9a0e-6c1c8f1a2b3c" });
    expect(fail(result)).toEqual({ error: "INTERNAL_ERROR" });
    expect(textOf(result)).not.toMatch(/SELECT|relation/);
    expect(logged).toEqual([boom]);
    await client.close();
  });
});

async function allowChatApprovals(userId: string, allow: boolean): Promise<void> {
  const r = await h.services.userSettings.update(userId, { allowChatApprovals: allow });
  expect(r.ok).toBe(true);
}

/** Owner-level SQL for simulating out-of-band data states (PGlite superuser, bypasses RLS). */
async function rawOwnerQuery(sql: string, params: unknown[]): Promise<void> {
  const owner = h.db.ownerDb as unknown as { $client: { query(q: string, p: unknown[]): Promise<unknown> } };
  await owner.$client.query(sql, params);
}

describe("links between records (2026-12-11)", () => {
  it("an agent links a recipe to a person; get_record shows both directions; search_records filters by linked_to", async () => {
    const sarahId = (await createSarah()).record_id as string;
    const recipeId = await createApprovedRecipe();
    // Appending a link is additive, but recipes stage every agent write (capture mode suggest).
    const staged = ok(
      await call(claude, "upsert_record", {
        pack_type: "recipes",
        id: recipeId,
        data: { related: [{ record_id: sarahId, note: "she taught me" }] },
      }),
    );
    expect(staged.status).toBe("pending");
    value(
      await h.services.pending.approve(
        alice,
        { kind: "user", detail: "dashboard" },
        staged.pending_change_id as string,
      ),
    );

    const recipe = ok(await call(claude, "get_record", { id: recipeId }));
    expect(recipe.related).toEqual([
      {
        id: sarahId,
        pack_type: "relationships",
        title: "Sarah Jenkins",
        status: "active",
        note: "she taught me",
      },
    ]);
    const person = ok(await call(claude, "get_record", { id: sarahId }));
    expect(person.linked_from).toEqual([
      { id: recipeId, pack_type: "recipes", title: "Weeknight Pad Thai", note: "she taught me" },
    ]);
    expect(person.linked_from_truncated).toBeUndefined();

    const hits = ok(await call(claude, "search_records", { linked_to: sarahId }));
    expect((hits.records as { id: string }[]).map((r) => r.id)).toEqual([recipeId]);
  });

  it("a link to an unknown record is a validation error the agent can act on", async () => {
    const result = await call(claude, "upsert_record", {
      pack_type: "relationships",
      data: { name: "Ann", related: [{ record_id: "8f2b1c3e-4a5d-4e6f-8a7b-9c0d1e2f3a4b" }] },
    });
    expect(textOf(result)).toContain("related/0/record_id");
    fail(result);
  });
});

function value<T>(r: { ok: true; value: T } | { ok: false; error: unknown }): T {
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
}
