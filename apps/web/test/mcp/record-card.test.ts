// MCP Apps preview card (spec 04 §4): resource registration, tool linkage, the card model carried in
// tool results, and the Approve/Reject gate (pending + opt-in + MCP Apps client).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { RECORD_CARD_URI, RESOURCE_MIME_TYPE } from "@/lib/mcp/apps";
import { CARD_DOCUMENT_CSP, recordCardHtml } from "@/lib/mcp/card-app";
import { buildCardModel, CARD_META_KEY, type CardModel } from "@/lib/mcp/card-model";
import { APP_URL, call, createHarness, type Harness, MCP_APPS_CAPABILITIES, ok } from "./harness";

let h: Harness;
let alice: string;

const sarah = {
  name: "Sarah Jenkins",
  relationship_type: "colleague",
  company: "Acme",
  last_contact_date: "2026-11-30",
};
const padThai = {
  title: "Weeknight Pad Thai",
  cuisine: "thai",
  tags: ["thai", "noodles"],
  prep_time_minutes: 15,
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
});

function cardOf(result: { _meta?: Record<string, unknown> }): CardModel {
  const card = result._meta?.[CARD_META_KEY] as CardModel | undefined;
  expect(card, "tool result carries the card model in _meta").toBeDefined();
  return card as CardModel;
}

async function allowChatApprovals(allow: boolean): Promise<void> {
  expect((await h.services.userSettings.update(alice, { allowChatApprovals: allow })).ok).toBe(true);
}

describe("record card resource", () => {
  it("is listed with the MCP Apps MIME type and no-network CSP metadata", async () => {
    const client = await h.connect(alice, { capabilities: MCP_APPS_CAPABILITIES });
    const { resources } = await client.listResources();
    const card = resources.find((r) => r.uri === RECORD_CARD_URI);
    expect(card).toMatchObject({ uri: "ui://kibako/record-card", mimeType: RESOURCE_MIME_TYPE });
    expect(RESOURCE_MIME_TYPE).toBe("text/html;profile=mcp-app");
    const ui = (card?._meta as { ui?: { csp?: Record<string, unknown> } } | undefined)?.ui;
    expect(ui?.csp).toEqual({
      connectDomains: [],
      resourceDomains: [],
      frameDomains: [],
      baseUriDomains: [],
    });

    const read = await client.readResource({ uri: RECORD_CARD_URI });
    const content = read.contents[0] as { mimeType?: string; text?: string; _meta?: unknown };
    expect(content.mimeType).toBe(RESOURCE_MIME_TYPE);
    expect(content.text).toBe(recordCardHtml());
    expect(content._meta).toEqual(card?._meta);
  });

  it("is a self-contained document: no external URLs, no innerHTML, a locked-down CSP", () => {
    const html = recordCardHtml();
    expect(html).not.toMatch(/(https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}/i);
    expect(html).not.toMatch(/\b(src|href)\s*=\s*["'][^"']/i);
    const css = html.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? "";
    expect(css.length).toBeGreaterThan(100);
    expect(css).not.toMatch(/@import|@font-face|url\(/i);
    expect(html).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/);
    expect(html).toContain(`content="${CARD_DOCUMENT_CSP}"`);
    expect(CARD_DOCUMENT_CSP).toMatch(/default-src 'none'/);
    expect(CARD_DOCUMENT_CSP).toMatch(/connect-src 'none'/);
  });

  it("links get_record and upsert_record (only) to the card via _meta.ui.resourceUri", async () => {
    const client = await h.connect(alice);
    const { tools } = await client.listTools();
    const linked = tools
      .filter(
        (t) =>
          (t._meta as { ui?: { resourceUri?: string } } | undefined)?.ui?.resourceUri === RECORD_CARD_URI,
      )
      .map((t) => t.name)
      .sort();
    expect(linked).toEqual(["get_record", "upsert_record"]);
    const upsert = tools.find((t) => t.name === "upsert_record");
    expect(upsert?._meta?.["ui/resourceUri"]).toBe(RECORD_CARD_URI);
  });
});

describe("card model in tool results", () => {
  it("upsert_record (active) carries the pack card: title, subtitle, badges, facts, dashboard link, no approvals", async () => {
    await allowChatApprovals(true);
    const host = await h.connect(alice, { capabilities: MCP_APPS_CAPABILITIES });
    const result = await call(host, "upsert_record", { pack_type: "relationships", data: sarah });
    const s = ok(result);
    const card = cardOf(result);
    expect(card).toMatchObject({
      v: 1,
      pack_type: "relationships",
      pack_name: "People",
      record_id: s.record_id,
      title: "Sarah Jenkins",
      subtitle: "Acme",
      status: "active",
      badges: [],
      url: `${APP_URL}/records/${s.record_id}`,
      can_resolve: false,
    });
    // The card's facts element (relationship type); avatars and signal lines are dashboard-only.
    expect(card.facts).toEqual([{ label: "Relationship", text: "Colleague" }]);
    // The model-facing channels are unchanged: the card lives only in _meta.
    expect(JSON.stringify(s)).not.toContain(CARD_META_KEY);
  });

  it("upsert_record (pending) shows the proposed data; can_resolve only with opt-in + MCP Apps client", async () => {
    const plain = await h.connect(alice);
    const staged = await call(plain, "upsert_record", { pack_type: "recipes", data: padThai });
    const s = ok(staged);
    expect(s.status).toBe("pending");
    expect(cardOf(staged)).toMatchObject({
      status: "pending",
      operation: "create",
      title: "Weeknight Pad Thai",
      subtitle: "Thai",
      badges: ["thai", "noodles"],
      pending_change_id: s.pending_change_id,
      url: `${APP_URL}/suggestions#${s.pending_change_id}`,
      can_resolve: false,
    });
    expect(cardOf(staged).facts).toContainEqual({ label: "Total time", text: "15 min" });

    // Setting off (default) + MCP Apps client → no buttons.
    const hostOff = await h.connect(alice, { capabilities: MCP_APPS_CAPABILITIES });
    const off = await call(hostOff, "upsert_record", {
      pack_type: "recipes",
      data: { ...padThai, title: "Green curry" },
    });
    expect(cardOf(off).can_resolve).toBe(false);

    // Setting on + plain client → no buttons.
    await allowChatApprovals(true);
    const plainOn = await h.connect(alice);
    const p = await call(plainOn, "upsert_record", {
      pack_type: "recipes",
      data: { ...padThai, title: "Laksa" },
    });
    expect(cardOf(p).can_resolve).toBe(false);

    // Setting on + MCP Apps client → buttons.
    const hostOn = await h.connect(alice, { capabilities: MCP_APPS_CAPABILITIES });
    const on = await call(hostOn, "upsert_record", {
      pack_type: "recipes",
      data: { ...padThai, title: "Pho" },
    });
    expect(cardOf(on)).toMatchObject({ status: "pending", can_resolve: true });
  });

  it("get_record carries an active card (never approvable) and counts the record's pending changes", async () => {
    await allowChatApprovals(true);
    const host = await h.connect(alice, { capabilities: MCP_APPS_CAPABILITIES });
    const created = ok(await call(host, "upsert_record", { pack_type: "relationships", data: sarah }));
    // A destructive update is always staged.
    ok(
      await call(host, "upsert_record", {
        pack_type: "relationships",
        id: created.record_id,
        data: { company: "Globex" },
      }),
    );
    const got = await call(host, "get_record", { id: created.record_id });
    expect(cardOf(got)).toMatchObject({
      status: "active",
      pending_count: 1,
      can_resolve: false,
      subtitle: "Acme",
    });
    expect(cardOf(got).pending_change_id).toBeUndefined();
  });

  it("errors carry no card", async () => {
    const client = await h.connect(alice);
    const result = await call(client, "get_record", { id: "00000000-0000-4000-8000-000000000000" });
    expect(result.isError).toBe(true);
    expect(result._meta?.[CARD_META_KEY]).toBeUndefined();
  });
});

describe("buildCardModel", () => {
  const base = {
    packType: "relationships",
    packName: "Relationships",
    recordId: "r1",
    appUrl: "https://brain.test/",
    canResolve: true,
    card: {
      type: "card" as const,
      header: { title: "data.name" },
      body: [
        { type: "field" as const, display: { field: "data.site", label: "Site", renderer: "link" as const } },
      ],
    },
  };

  it("drops unsafe links but keeps their text; never approvable when active", () => {
    const m = buildCardModel({
      ...base,
      status: "active",
      data: { name: "<img src=x onerror=alert(1)>", site: "javascript:alert(1)" },
    });
    expect(m.title).toBe("<img src=x onerror=alert(1)>"); // plain text: the shell uses textContent
    expect(m.facts).toEqual([{ label: "Site", text: "javascript:alert(1)" }]);
    expect(m.can_resolve).toBe(false);
    expect(m.url).toBe("https://brain.test/records/r1");
  });

  it("keeps safe links and requires a pending change id for can_resolve", () => {
    const m = buildCardModel({ ...base, status: "pending", data: { name: "A", site: "https://ex.com/a" } });
    expect(m.facts[0]).toEqual({ label: "Site", text: "https://ex.com/a", href: "https://ex.com/a" });
    expect(m.can_resolve).toBe(false);
    const withId = buildCardModel({ ...base, status: "pending", data: { name: "A" }, pendingChangeId: "p1" });
    expect(withId).toMatchObject({ can_resolve: true, url: "https://brain.test/suggestions#p1" });
  });
});
