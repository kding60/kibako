// MCP Apps preview card — the `ui://kibako/record-card` resource (spec 04 §4).
//
// The resource is ONE static HTML shell (hosts fetch/cache it per URI, possibly before any tool
// call); the data arrives per tool call through the MCP Apps postMessage bridge
// (`ui/notifications/tool-result`, whose params are the CallToolResult). The server pre-computes a
// plain-text card model (`_meta["kibako/card"]`, see card-model.ts) and this script places it
// with createElement/textContent only — never innerHTML — and re-checks every href.
//
// `recordCardApp` is serialized into the page with Function.prototype.toString, so it must be fully
// self-contained: no imports, no references to module scope, no async/await (no compiler helpers).

import { RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";

export const RECORD_CARD_URI = "ui://kibako/record-card";
export { RESOURCE_MIME_TYPE };

/** MCP Apps protocol revision the card speaks (ext-apps 2.0.4 LATEST_PROTOCOL_VERSION). */
export const CARD_PROTOCOL_VERSION = "2026-01-26";

export interface CardAppApi {
  /** Renders a card model (or a fallback from structuredContent) into #card. */
  renderResult(result: unknown): void;
  /** Entry for a JSON-RPC message from the host (exposed for tests). */
  handleMessage(message: unknown): void;
  safeHref(value: unknown): string | undefined;
  hostCapabilities(): Record<string, unknown>;
}

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: unknown) => void;
}

/**
 * The card's whole client program. `win` is the iframe window; `post` sends a JSON-RPC message to
 * the host (default: `win.parent.postMessage(msg, "*")`, as the ext-apps PostMessageTransport does).
 */
export function recordCardApp(win: Window, post?: (msg: unknown) => void): CardAppApi {
  const doc = win.document;
  const META_KEY = "kibako/card";
  const send =
    post ??
    ((msg: unknown) => {
      win.parent.postMessage(msg, "*");
    });
  let nextId = 1;
  const pending: Record<string, Pending> = {};
  let hostCaps: Record<string, unknown> = {};
  let lastModel: Record<string, unknown> | null = null;

  function isObj(v: unknown): v is Record<string, unknown> {
    return typeof v === "object" && v !== null && !Array.isArray(v);
  }
  function str(v: unknown): string {
    return typeof v === "string" ? v : typeof v === "number" ? String(v) : "";
  }

  // Port of lib/view-utils/links.ts safeHref: only absolute http(s) / mailto URLs.
  function safeHref(value: unknown): string | undefined {
    if (typeof value !== "string") return undefined;
    const trimmed = value.trim();
    // biome-ignore lint/suspicious/noControlCharactersInRegex: intentional control-character check
    if (trimmed === "" || /[\u0000-\u001f\u007f\s]/.test(trimmed)) return undefined;
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      return undefined;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:" && url.protocol !== "mailto:") return undefined;
    if (url.protocol !== "mailto:" && url.hostname === "") return undefined;
    return url.href;
  }

  function request(method: string, params: unknown): Promise<unknown> {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending[String(id)] = { resolve, reject };
      send({ jsonrpc: "2.0", id, method, params });
    });
  }
  function notify(method: string, params?: unknown): void {
    send(params === undefined ? { jsonrpc: "2.0", method } : { jsonrpc: "2.0", method, params });
  }

  function el(tag: string, cls?: string, text?: string): HTMLElement {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function link(text: string, href: string | undefined, cls: string): HTMLElement {
    const safe = safeHref(href);
    if (!safe) return el("span", cls, text);
    const a = el("a", cls, text) as HTMLAnchorElement;
    a.setAttribute("href", safe);
    a.setAttribute("target", "_blank");
    a.setAttribute("rel", "noopener noreferrer nofollow");
    a.addEventListener("click", (event) => {
      // Sandboxed iframes usually cannot open windows: ask the host (ui/open-link) when it can.
      if (!hostCaps.openLinks) return;
      event.preventDefault();
      request("ui/open-link", { url: safe }).catch(() => undefined);
    });
    return a;
  }

  function root(): HTMLElement {
    let r = doc.getElementById("card");
    if (!r) {
      r = el("main");
      r.id = "card";
      doc.body.appendChild(r);
    }
    return r;
  }

  function statusBadge(status: string): HTMLElement {
    const label =
      status === "pending"
        ? "Pending approval"
        : status === "archived"
          ? "Archived"
          : status === "approved"
            ? "Approved"
            : status === "rejected"
              ? "Rejected"
              : status === "failed"
                ? "Approval failed"
                : "Saved";
    const tone =
      status === "pending" ? "pending" : status === "failed" || status === "rejected" ? "muted" : "saved";
    const b = el("span", `status status-${tone}`, label);
    b.setAttribute("data-status", status);
    return b;
  }

  /** Card model from a tool result: `_meta[META_KEY]`, else a minimal one from structuredContent. */
  function modelOf(result: unknown): Record<string, unknown> | null {
    if (!isObj(result)) return null;
    const meta = isObj(result._meta) ? result._meta : {};
    if (isObj(meta[META_KEY])) return meta[META_KEY] as Record<string, unknown>;
    const sc = isObj(result.structuredContent) ? result.structuredContent : null;
    if (!sc) return null;
    const status = str(sc.status);
    return {
      title: str(sc.title) || "Record",
      pack_name: str(sc.pack_type),
      status: status === "pending" ? "pending" : status === "archived" ? "archived" : "active",
      url: sc.url,
      badges: [],
      facts: [],
      can_resolve: false,
    };
  }

  function render(model: Record<string, unknown>): void {
    lastModel = model;
    const r = root();
    r.replaceChildren();
    const status = str(model.status) || "active";
    const card = el("article", `card${status === "pending" ? " is-pending" : ""}`);

    const head = el("header", "head");
    const eyebrow = el("div", "eyebrow");
    eyebrow.appendChild(el("span", "pack", str(model.pack_name) || str(model.pack_type) || "Record"));
    const op = str(model.operation);
    if (status === "pending" && op) eyebrow.appendChild(el("span", "op", `proposed ${op}`));
    head.appendChild(eyebrow);
    head.appendChild(statusBadge(status));
    card.appendChild(head);

    card.appendChild(el("h1", "title", str(model.title) || "Untitled"));
    const subtitle = str(model.subtitle);
    if (subtitle) card.appendChild(el("p", "subtitle", subtitle));

    const badges = Array.isArray(model.badges) ? model.badges.map(str).filter(Boolean) : [];
    if (badges.length > 0) {
      const ul = el("ul", "badges");
      for (const b of badges) ul.appendChild(el("li", "badge", b));
      card.appendChild(ul);
    }

    const facts = Array.isArray(model.facts) ? model.facts.filter(isObj) : [];
    if (facts.length > 0) {
      const dl = el("dl", "facts");
      for (const f of facts) {
        const row = el("div", "fact");
        row.appendChild(el("dt", "", str(f.label)));
        const dd = el("dd");
        dd.appendChild(
          f.href !== undefined ? link(str(f.text), str(f.href), "value-link") : el("span", "", str(f.text)),
        );
        row.appendChild(dd);
        dl.appendChild(row);
      }
      card.appendChild(dl);
    }

    const changed = Array.isArray(model.changed_fields) ? model.changed_fields.map(str).filter(Boolean) : [];
    // A create proposes every field: listing them adds nothing. Show the fields of an update only.
    if (status === "pending" && op === "update" && changed.length > 0) {
      card.appendChild(el("p", "note", `Fields: ${changed.join(", ")}`));
    }
    const pendingCount = typeof model.pending_count === "number" ? model.pending_count : 0;
    if (status !== "pending" && pendingCount > 0) {
      card.appendChild(
        el(
          "p",
          "note note-pending",
          `${pendingCount} change${pendingCount === 1 ? "" : "s"} waiting for your approval`,
        ),
      );
    }

    const result = el("p", "result");
    result.setAttribute("role", "status");
    result.setAttribute("aria-live", "polite");
    card.appendChild(result);

    const foot = el("footer", "foot");
    const pendingId = str(model.pending_change_id);
    // Approve/Reject only for a pending change, only when the server said resolve_pending is
    // available (user opt-in + MCP Apps client) AND the host can proxy tool calls.
    const canResolve =
      status === "pending" && pendingId !== "" && model.can_resolve === true && !!hostCaps.serverTools;
    if (canResolve) {
      const approve = el("button", "btn btn-primary", "Approve") as HTMLButtonElement;
      const reject = el("button", "btn", "Reject") as HTMLButtonElement;
      approve.type = "button";
      reject.type = "button";
      approve.setAttribute("data-action", "approve");
      reject.setAttribute("data-action", "reject");
      const decide = (decision: "approve" | "reject") => {
        approve.disabled = true;
        reject.disabled = true;
        result.textContent = decision === "approve" ? "Approving…" : "Rejecting…";
        request("tools/call", {
          name: "resolve_pending",
          arguments: { pending_change_id: pendingId, decision },
        }).then(
          (res) => showResolution(card, res),
          () => {
            approve.disabled = false;
            reject.disabled = false;
            result.textContent = "Could not reach the server. Try again, or review it in Suggestions.";
          },
        );
      };
      approve.addEventListener("click", () => decide("approve"));
      reject.addEventListener("click", () => decide("reject"));
      foot.appendChild(approve);
      foot.appendChild(reject);
      foot.appendChild(
        link("Open in dashboard", str(model.url) || str(model.suggestions_url), "btn btn-quiet"),
      );
    } else if (status === "pending") {
      foot.appendChild(
        link("Review suggestions", str(model.url) || str(model.suggestions_url), "btn btn-primary"),
      );
    } else {
      foot.appendChild(link("Open in dashboard", str(model.url), "btn"));
      if (pendingCount > 0)
        foot.appendChild(link("Review suggestions", str(model.suggestions_url), "btn btn-quiet"));
    }
    card.appendChild(foot);
    r.appendChild(card);
  }

  function showResolution(card: HTMLElement, res: unknown): void {
    const sc = isObj(res) && isObj(res.structuredContent) ? res.structuredContent : {};
    const isError = isObj(res) && res.isError === true;
    const status = str(sc.status);
    for (const b of Array.from(card.querySelectorAll("button"))) b.remove();
    const shown = !isError && (status === "approved" || status === "rejected") ? status : "failed";
    const badge = card.querySelector(".status");
    if (badge) badge.replaceWith(statusBadge(shown));
    card.classList.remove("is-pending");
    const out = card.querySelector(".result");
    if (!out) return;
    out.replaceChildren();
    if (shown === "approved") out.appendChild(el("span", "", "Approved and saved."));
    else if (shown === "rejected") out.appendChild(el("span", "", "Rejected. Nothing was saved."));
    else {
      const content = isObj(res) && Array.isArray(res.content) ? res.content : [];
      const first = content.find((c) => isObj(c) && c.type === "text");
      const text = isObj(first) ? str(first.text).split("\n")[0] : "";
      out.appendChild(el("span", "", text || "The change could not be applied."));
      const errors = Array.isArray(sc.errors) ? sc.errors.filter(isObj) : [];
      if (errors.length > 0) {
        const ul = el("ul", "errors");
        for (const e of errors.slice(0, 6)) {
          ul.appendChild(el("li", "", `${str(e.path) || "/"}: ${str(e.message)}`));
        }
        out.appendChild(ul);
      }
    }
    const url = safeHref(sc.url);
    const foot = card.querySelector(".foot");
    if (foot && url && shown === "approved") {
      foot.replaceChildren(link("Open in dashboard", url, "btn"));
    }
  }

  function renderResult(result: unknown): void {
    const model = modelOf(result);
    const r = root();
    if (!model) {
      r.replaceChildren(el("p", "empty", "Nothing to preview."));
      return;
    }
    render(model);
  }

  function applyTheme(ctx: unknown): void {
    if (!isObj(ctx)) return;
    const theme = str(ctx.theme);
    if (theme === "dark" || theme === "light") doc.documentElement.setAttribute("data-theme", theme);
  }

  function handleMessage(message: unknown): void {
    if (!isObj(message) || message.jsonrpc !== "2.0") return;
    const method = typeof message.method === "string" ? message.method : undefined;
    const hasId = typeof message.id === "string" || typeof message.id === "number";
    if (!method && hasId) {
      const p = pending[String(message.id)];
      if (!p) return;
      delete pending[String(message.id)];
      if (isObj(message.error)) p.reject(message.error);
      else p.resolve(message.result);
      return;
    }
    if (!method) return;
    if (method === "ui/notifications/tool-result") renderResult(message.params);
    else if (method === "ui/notifications/host-context-changed") applyTheme(message.params);
    else if (hasId) {
      // Requests from the host: teardown / ping succeed; anything else is not implemented.
      if (method === "ui/resource-teardown" || method === "ping") {
        send({ jsonrpc: "2.0", id: message.id, result: {} });
      } else {
        send({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "Method not found" } });
      }
    }
  }

  win.addEventListener("message", (event: MessageEvent) => {
    // Only the embedding host may talk to the card (ext-apps PostMessageTransport does the same).
    if (event.source !== win.parent) return;
    handleMessage(event.data);
  });

  if (post || win.parent !== win) {
    request("ui/initialize", {
      appInfo: { name: "kibako-record-card", version: "1.0.0" },
      appCapabilities: {},
      protocolVersion: "2026-01-26",
    }).then(
      (res) => {
        if (isObj(res)) {
          hostCaps = isObj(res.hostCapabilities) ? res.hostCapabilities : {};
          applyTheme(res.hostContext);
        }
        notify("ui/notifications/initialized");
        if (lastModel) render(lastModel);
      },
      () => undefined,
    );
    const RO = (win as unknown as { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
    if (RO) {
      new RO(() => {
        const h = doc.documentElement.scrollHeight;
        notify("ui/notifications/size-changed", { height: h });
      }).observe(doc.documentElement);
    }
  }

  return {
    renderResult,
    handleMessage,
    safeHref,
    hostCapabilities: () => hostCaps,
  };
}

const CARD_CSS = `
/* The dashboard's "recipe box" palette (apps/web/app/globals.css), restated here because the card is
   a self-contained document: card stock, walnut ink, bay-leaf green, amber only for "waiting on you".
   System fonts; the dark values are written out twice (media query and the host's data-theme)
   rather than with light-dark(), which older embedded webviews do not have. */
:root{color-scheme:light dark;--bg:oklch(0.988 0.01 90);--fg:oklch(0.28 0.022 55);--muted:oklch(0.47 0.022 60);
--border:oklch(0.845 0.022 86);--accent:oklch(0.43 0.075 148);--accent-fg:oklch(0.988 0.01 90);
--chip:oklch(0.925 0.02 88);--pending:oklch(0.66 0.13 68);--pending-fg:oklch(0.42 0.09 58);
--pending-bg:oklch(0.94 0.05 84);--shadow:oklch(0.42 0.05 70);
--serif:"Iowan Old Style","Palatino Linotype",Palatino,Charter,Georgia,serif;
--sans:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--bg:oklch(0.262 0.014 65);--fg:oklch(0.9 0.022 85);--muted:oklch(0.72 0.022 78);--border:oklch(0.4 0.016 68);
--accent:oklch(0.75 0.06 150);--accent-fg:oklch(0.2 0.03 150);--chip:oklch(0.32 0.015 65);--pending:oklch(0.8 0.12 78);
--pending-fg:oklch(0.87 0.095 82);--pending-bg:oklch(0.31 0.04 72);--shadow:oklch(0.08 0.01 60)}}
:root[data-theme=dark]{--bg:oklch(0.262 0.014 65);--fg:oklch(0.9 0.022 85);--muted:oklch(0.72 0.022 78);--border:oklch(0.4 0.016 68);
--accent:oklch(0.75 0.06 150);--accent-fg:oklch(0.2 0.03 150);--chip:oklch(0.32 0.015 65);--pending:oklch(0.8 0.12 78);
--pending-fg:oklch(0.87 0.095 82);--pending-bg:oklch(0.31 0.04 72);--shadow:oklch(0.08 0.01 60)}
*{box-sizing:border-box}html,body{margin:0;background:transparent;color:var(--fg);font:14px/1.5 var(--sans)}
#card{padding:2px 2px 4px}
.card{background:var(--bg);border:1px solid var(--border);border-radius:10px;padding:14px 16px 0;max-width:560px;
box-shadow:0 1px 0 color-mix(in oklch,var(--shadow) 7%,transparent),0 2px 6px -2px color-mix(in oklch,var(--shadow) 16%,transparent)}
.card.is-pending{border-color:color-mix(in oklch,var(--pending) 70%,var(--border))}
.head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.eyebrow{display:flex;gap:8px;align-items:baseline;min-width:0;color:var(--muted);font-size:13px}
.pack{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.status{flex:none;border-radius:6px;padding:1px 8px;font-size:12px;font-weight:600;border:1px solid transparent}
.status-saved{color:var(--accent);border-color:color-mix(in oklch,var(--accent) 40%,transparent)}
.status-pending{color:var(--pending-fg);background:var(--pending-bg)}
.status-muted{color:var(--muted);border-color:var(--border)}
.title{margin:6px 0 0;font:500 20px/1.25 var(--serif);letter-spacing:-.005em;text-wrap:balance;overflow-wrap:anywhere}
.subtitle{margin:2px 0 0;color:var(--muted);overflow-wrap:anywhere}
.badges{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 0;padding:0;list-style:none}
.badge{background:var(--chip);border-radius:6px;padding:1px 8px;font-size:12px}
.facts{display:flex;flex-wrap:wrap;gap:4px 16px;margin:10px 0 0}
.fact{display:flex;gap:6px;align-items:baseline;min-width:0}.fact dt{color:var(--muted)}.fact dd{margin:0;font-weight:500;overflow-wrap:anywhere}
.value-link{color:var(--accent);text-underline-offset:.2em}
.note{margin:10px 0 0;color:var(--muted);font-size:13px}.note-pending{color:var(--pending-fg)}
.result{margin:10px 0 0;font-size:13px}.result:empty{display:none}.errors{margin:4px 0 0;padding-left:18px;color:var(--muted)}
.foot{display:flex;flex-wrap:wrap;gap:6px;margin:12px -16px 0;padding:8px 16px;border-top:1px dashed var(--border)}
.btn{display:inline-flex;align-items:center;height:32px;padding:0 12px;border-radius:8px;border:1px solid var(--border);
background:transparent;color:var(--fg);font:500 13px var(--sans);text-decoration:none;cursor:pointer;
transition:border-color .12s,background-color .12s;touch-action:manipulation}
.btn:hover{border-color:color-mix(in oklch,var(--fg) 35%,transparent)}.btn:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.btn-primary{background:var(--accent);border-color:var(--accent);color:var(--accent-fg)}
.btn-primary:hover{background:color-mix(in oklch,var(--accent),var(--fg) 16%)}
.btn-quiet{border-color:transparent;color:var(--muted)}.btn:disabled{opacity:.55;cursor:default}
.empty{color:var(--muted);margin:8px}
@media (prefers-reduced-motion:reduce){.btn{transition:none}}
`;

/** CSP of the card document itself (defense in depth next to the host's sandbox CSP). */
export const CARD_DOCUMENT_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'none'; " +
  "font-src 'none'; connect-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'";

/** The self-contained card document: inline CSS + inline script, no external URL of any kind. */
export function recordCardHtml(): string {
  return [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    `<meta http-equiv="Content-Security-Policy" content="${CARD_DOCUMENT_CSP}">`,
    "<title>Kibako record</title>",
    `<style>${CARD_CSS}</style>`,
    '</head><body><main id="card"><p class="empty">Loading…</p></main>',
    `<script>(${recordCardApp.toString()})(window);</script>`,
    "</body></html>",
  ].join("");
}
