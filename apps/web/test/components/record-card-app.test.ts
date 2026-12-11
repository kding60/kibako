// The MCP Apps card's client program (lib/mcp/card-app.ts) in jsdom: hostile data stays inert text,
// links pass the safe-href allow-list, Approve/Reject appear only for pending + can_resolve + a host
// that proxies tool calls, and the buttons call resolve_pending through the bridge.
import { JSDOM } from "jsdom";
import { beforeEach, describe, expect, it } from "vitest";
import { type CardAppApi, recordCardApp, recordCardHtml } from "@/lib/mcp/card-app";
import { CARD_META_KEY, type CardModel } from "@/lib/mcp/card-model";

type Msg = { jsonrpc: "2.0"; id?: number; method?: string; params?: Record<string, unknown> };

const HOSTILE = '<img src=x onerror="window.__pwned=1">';

function model(over: Partial<CardModel> = {}): CardModel {
  return {
    v: 1,
    pack_type: "recipes",
    pack_name: "Recipes",
    record_id: "r1",
    title: "Pad Thai",
    status: "pending",
    operation: "create",
    badges: ["thai"],
    facts: [{ label: "Prep", text: "15 m" }],
    changed_fields: ["title"],
    url: "https://brain.test/suggestions#p1",
    pending_change_id: "p1",
    pending_count: 0,
    suggestions_url: "https://brain.test/suggestions",
    can_resolve: true,
    ...over,
  };
}

function toolResult(card: CardModel) {
  return {
    content: [{ type: "text", text: "receipt" }],
    structuredContent: {},
    _meta: { [CARD_META_KEY]: card },
  };
}

let sent: Msg[];
let app: CardAppApi;

/** Boots the app against a fake host that answers ui/initialize with `hostCapabilities`. */
async function boot(hostCapabilities: Record<string, unknown> = { serverTools: {}, openLinks: {} }) {
  document.body.replaceChildren();
  const main = document.createElement("main");
  main.id = "card";
  document.body.appendChild(main);
  sent = [];
  app = recordCardApp(window, (m) => sent.push(m as Msg));
  const init = sent.find((m) => m.method === "ui/initialize");
  expect(init?.params).toMatchObject({ protocolVersion: "2026-01-26" });
  app.handleMessage({ jsonrpc: "2.0", id: init?.id, result: { hostCapabilities, hostContext: {} } });
  await Promise.resolve();
  await Promise.resolve();
  expect(sent.some((m) => m.method === "ui/notifications/initialized")).toBe(true);
}

function show(card: CardModel) {
  app.handleMessage({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params: toolResult(card) });
}

const buttons = () => Array.from(document.querySelectorAll("button")).map((b) => b.textContent);
const links = () =>
  Array.from(document.querySelectorAll("a")).map((a) => ({
    text: a.textContent,
    href: a.getAttribute("href"),
  }));

beforeEach(() => {
  (window as unknown as { __pwned?: number }).__pwned = undefined;
});

describe("record card app", () => {
  it("renders hostile strings as text and drops javascript: links", async () => {
    await boot();
    show(
      model({
        title: HOSTILE,
        subtitle: HOSTILE,
        badges: [HOSTILE],
        facts: [
          { label: HOSTILE, text: "click", href: "javascript:alert(1)" },
          { label: "Site", text: "ok", href: "https://example.com/x" },
        ],
        url: "javascript:alert(1)",
        status: "active",
        can_resolve: false,
      }),
    );
    expect(document.querySelector("img")).toBeNull();
    expect(document.querySelector(".title")?.textContent).toBe(HOSTILE);
    expect(document.querySelector(".badge")?.textContent).toBe(HOSTILE);
    for (const a of links()) expect(a.href ?? "").not.toMatch(/^javascript:/i);
    expect(links()).toContainEqual({ text: "ok", href: "https://example.com/x" });
    // The unsafe dashboard URL becomes inert text, not a link.
    expect(links().map((l) => l.text)).not.toContain("Open in dashboard");
    expect(document.body.textContent).toContain("Open in dashboard");
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
  });

  it("safeHref allow-list matches the dashboard's", async () => {
    await boot();
    expect(app.safeHref("https://a.example/b")).toBe("https://a.example/b");
    expect(app.safeHref("mailto:x@y.z")).toBe("mailto:x@y.z");
    for (const bad of [
      "javascript:alert(1)",
      "java\tscript:alert(1)",
      "data:text/html,x",
      "/relative",
      "",
      5,
    ]) {
      expect(app.safeHref(bad)).toBeUndefined();
    }
  });

  it("shows Approve/Reject for a pending change when allowed, and calls resolve_pending", async () => {
    await boot();
    show(model());
    expect(document.querySelector(".status")?.textContent).toBe("Pending approval");
    expect(buttons()).toEqual(["Approve", "Reject"]);
    (document.querySelector('[data-action="approve"]') as HTMLButtonElement).click();
    const call = sent.find((m) => m.method === "tools/call");
    expect(call?.params).toEqual({
      name: "resolve_pending",
      arguments: { pending_change_id: "p1", decision: "approve" },
    });
    app.handleMessage({
      jsonrpc: "2.0",
      id: call?.id,
      result: {
        content: [{ type: "text", text: "Approved" }],
        structuredContent: { status: "approved", url: "https://brain.test/records/r1" },
      },
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(buttons()).toEqual([]);
    expect(document.querySelector(".status")?.textContent).toBe("Approved");
    expect(links()).toContainEqual({ text: "Open in dashboard", href: "https://brain.test/records/r1" });
  });

  it("reports a failed approval with its errors", async () => {
    await boot();
    show(model());
    (document.querySelector('[data-action="reject"]') as HTMLButtonElement).click();
    const call = sent.find((m) => m.method === "tools/call");
    expect(call?.params?.arguments).toMatchObject({ decision: "reject" });
    app.handleMessage({
      jsonrpc: "2.0",
      id: call?.id,
      result: {
        isError: true,
        content: [{ type: "text", text: "Approval failed; the change was marked failed.\n..." }],
        structuredContent: { status: "failed", errors: [{ path: "/title", message: HOSTILE }] },
      },
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(document.querySelector(".status")?.textContent).toBe("Approval failed");
    expect(document.querySelector(".errors li")?.textContent).toBe(`/title: ${HOSTILE}`);
    expect(document.querySelector("img")).toBeNull();
  });

  it("never shows Approve for an active record, without opt-in, or when the host cannot call tools", async () => {
    await boot();
    show(model({ status: "active", can_resolve: true, url: "https://brain.test/records/r1" }));
    expect(buttons()).toEqual([]);
    expect(links().map((l) => l.text)).toEqual(["Open in dashboard"]);

    show(model({ can_resolve: false }));
    expect(buttons()).toEqual([]);
    expect(links()).toEqual([{ text: "Review suggestions", href: "https://brain.test/suggestions#p1" }]);

    await boot({ openLinks: {} }); // no serverTools
    show(model());
    expect(buttons()).toEqual([]);
    expect(links().map((l) => l.text)).toEqual(["Review suggestions"]);
  });

  it("opens links through the host (ui/open-link) when it supports openLinks", async () => {
    await boot();
    show(model({ status: "active", url: "https://brain.test/records/r1" }));
    (document.querySelector("a") as HTMLAnchorElement).click();
    expect(sent.find((m) => m.method === "ui/open-link")?.params).toEqual({
      url: "https://brain.test/records/r1",
    });
  });

  it("falls back to structuredContent when the result has no card model", async () => {
    await boot();
    app.handleMessage({
      jsonrpc: "2.0",
      method: "ui/notifications/tool-result",
      params: {
        content: [],
        structuredContent: { status: "pending", url: "https://brain.test/suggestions#p9" },
      },
    });
    expect(document.querySelector(".status")?.textContent).toBe("Pending approval");
    expect(links()).toEqual([{ text: "Review suggestions", href: "https://brain.test/suggestions#p9" }]);
  });

  it("the serialized page script runs on its own and renders a tool result", () => {
    const dom = new JSDOM(recordCardHtml(), { runScripts: "dangerously" });
    const w = dom.window;
    const data = {
      jsonrpc: "2.0",
      method: "ui/notifications/tool-result",
      params: toolResult(model({ title: HOSTILE })),
    };
    w.dispatchEvent(new w.MessageEvent("message", { data, source: w as unknown as Window }));
    expect(w.document.querySelector(".title")?.textContent).toBe(HOSTILE);
    expect(w.document.querySelector("img")).toBeNull();
    // A message from anything but the parent window is ignored.
    const other = { ...data, params: toolResult(model({ title: "spoofed" })) };
    w.dispatchEvent(new w.MessageEvent("message", { data: other }));
    expect(w.document.querySelector(".title")?.textContent).toBe(HOSTILE);
    dom.window.close();
  });
});
