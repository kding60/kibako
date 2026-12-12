import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { InMemoryUnitOfWork } from "@core/domain/testing";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { principalFor } from "@/lib/server/principal";

/**
 * Spec 09 D4/D5: every server action and every mutating route handler refuses a demo session, and
 * leaves tenant data untouched. The lists below are built from the source tree, so a new action or a
 * new POST/PUT/PATCH/DELETE handler fails this file until it is added to CALLS (and refused) or to
 * EXEMPT (with the reason it is safe for a read-only session).
 *
 * Runs the real path below the session: action → container (read-only principal) → domain services
 * → an in-memory UnitOfWork. Only the session, the database handle, env and Next's request APIs are
 * stubbed.
 */
const WEB_ROOT = join(__dirname, "..", "..");
const demoUser = { id: "demo-user", name: "Demo", email: "demo@example.com", readOnly: true };
const ORIGIN = "http://localhost:3000";
const mediaDir = mkdtempSync(join(tmpdir(), "kibako-demo-test-"));
const uow = new InMemoryUnitOfWork();

vi.mock("@/lib/server/session", () => ({
  getSessionUser: async () => demoUser,
  requireUser: async () => demoUser,
}));
vi.mock("@/lib/server/db", () => ({
  getAppUnitOfWork: () => uow,
  getAuthDb: () => {
    throw new Error("auth db not available in this test");
  },
}));
vi.mock("@/lib/server/env", () => ({
  getEnv: () => ({ APP_URL: ORIGIN, LINK_PREVIEWS: "off", COVERS: "off", NODE_ENV: "test" }),
  getMediaConfig: () => ({ store: "local", localDir: mediaDir, quotaBytes: 10_000_000 }),
  appOrigins: () => [ORIGIN],
}));
vi.mock("@/lib/server/auth", () => ({
  getAuth: () => ({ api: { signOut: vi.fn() } }),
  SIGN_IN_PATH: "/sign-in",
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));

const { getServices } = await import("@/lib/server/container");

let recordId = "";

beforeAll(async () => {
  const rw = getServices(principalFor(false));
  const created = await rw.records.upsert(
    demoUser.id,
    { kind: "user", detail: "seed" },
    {
      packType: "recipes",
      data: { title: "Soup", ingredients: [{ item: "water" }], instructions: ["Boil."] },
    },
  );
  if (!created.ok) throw new Error(`seed failed: ${JSON.stringify(created.error)}`);
  recordId = created.value.recordId;
  const settings = await rw.userSettings.update(demoUser.id, { allowChatApprovals: false });
  if (!settings.ok) throw new Error(`seed failed: ${JSON.stringify(settings.error)}`);
});

afterAll(() => rmSync(mediaDir, { recursive: true, force: true }));

/** The in-memory store's whole state (tests only: it is private by design). */
function tenantState(): unknown {
  return structuredClone((uow as unknown as { state: unknown }).state);
}

// ---------------------------------------------------------------------------------------------
// Server actions

type Fn = (...args: unknown[]) => Promise<unknown>;

/** How to call each action with input that passes its Zod schema. */
const CALLS: Record<string, () => unknown[]> = {
  "records.createRecordAction": () => [{ packType: "recipes", data: { title: "Bread" } }],
  "records.updateRecordAction": () => [{ packType: "recipes", id: recordId, patch: { title: "Stew" } }],
  "records.patchFieldAction": () => [recordId, "data.bookmarked", true],
  "records.archiveRecordAction": () => [{ id: recordId }],
  "records.restoreRecordAction": () => [{ id: recordId }],
  "history.revertRevisionAction": () => [{ recordId }],
  "pending.approvePendingAction": () => [{ id: "pending-1" }],
  "pending.rejectPendingAction": () => [{ id: "pending-1" }],
  "pending.approveAllPendingAction": () => [{}],
  "views.saveViewOverrideAction": () => [{ packType: "recipes", override: { list: { sort: "title" } } }],
  "views.resetViewOverrideAction": () => [{ packType: "recipes" }],
  "settings.updatePackSettingsAction": () => [{ packType: "recipes", enabled: false }],
  "settings.updateUserSettingsAction": () => [{ allowChatApprovals: true }],
  "media.removePhotoAction": () => [{ mediaId: "media-1" }],
  "link-previews.refreshLinkPreviewAction": () => [recordId],
  "covers.removeCoverAction": () => [recordId],
};

/** Actions a read-only session may run, and why. */
const EXEMPT: Record<string, string> = {
  "auth.signOutAction": "ends the caller's own session; no tenant data",
  "demo.exitDemoAction": "ends the caller's own demo session; no tenant data",
  "records.findLinkCandidatesAction":
    "a read (search for the link picker); the services refuse any write anyway",
};

/** Every .ts/.tsx file under the given folders of the app. */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry.name) ? [path] : [];
  });
}

/** Where a module declares server actions: a file-level directive, and/or inline ones in functions. */
function serverDirectives(source: string): { fileLevel: boolean; inline: number } {
  const fileLevel = /^(?:\s*(?:\/\/[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/))*\s*["']use server["']/.test(source);
  // Inline: the directive as the first statement of any block body (function, method, arrow function,
  // one-line or not), after comments or other directives.
  const inline = [
    ...source.matchAll(
      /\{\s*(?:(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/|["'](?!use server)[^"'\n]*["'];?)\s*)*["']use server["']/g,
    ),
  ].length;
  return { fileLevel, inline };
}

const ACTIONS_DIR = join(WEB_ROOT, "lib", "actions");

/** Subfolders of lib/actions: not scanned for actions, so not allowed. */
function actionSubfolders(): string[] {
  return readdirSync(ACTIONS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}

async function serverActions(): Promise<Map<string, Fn>> {
  const dir = ACTIONS_DIR;
  const found = new Map<string, Fn>();
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith(".ts"))
    .sort()) {
    const source = readFileSync(join(dir, file), "utf8");
    if (!serverDirectives(source).fileLevel) continue;
    const name = file.replace(/\.ts$/, "");
    const mod = (await import(/* @vite-ignore */ join(dir, file))) as Record<string, unknown>;
    for (const [exported, value] of Object.entries(mod)) {
      if (typeof value === "function") found.set(`${name}.${exported}`, value as Fn);
    }
  }
  return found;
}

function isRefusal(result: unknown): boolean {
  if (typeof result !== "object" || result === null) return false;
  const r = result as { ok?: unknown; readOnly?: unknown; error?: { code?: unknown } };
  return r.ok === false && (r.error?.code === "READ_ONLY_DEMO" || r.readOnly === true);
}

const actions = await serverActions();

describe("every server action refuses a demo session (spec 09 D5)", () => {
  it('server actions live only in lib/actions, as whole "use server" modules', () => {
    const misplaced = ["app", "lib", "components"]
      .flatMap((dir) => sourceFiles(join(WEB_ROOT, dir)))
      .filter((file) => {
        const { fileLevel, inline } = serverDirectives(readFileSync(file, "utf8"));
        const inActions = file.startsWith(ACTIONS_DIR);
        return inline > 0 || (fileLevel && !inActions);
      })
      .map((file) => relative(WEB_ROOT, file));
    expect(
      misplaced,
      'move the action to lib/actions (a file-level "use server" module) so this test sees it',
    ).toEqual([]);
    expect(actionSubfolders(), "lib/actions must stay flat: this test reads only its top level").toEqual([]);
    // The detector itself.
    expect(serverDirectives('const a = async () => { "use server"; return 1; };').inline).toBe(1);
    expect(
      serverDirectives("export function f(x: number) {\n  // why\n  'use server'\n  return x;\n}").inline,
    ).toBe(1);
    expect(serverDirectives('class C { async m() { "use strict"; "use server"; } }').inline).toBe(1);
    expect(serverDirectives('const s = "use server";\nconst o = { k: "use server" };').inline).toBe(0);
    expect(serverDirectives('// not a "use server" module\nexport const x = 1;')).toEqual({
      fileLevel: false,
      inline: 0,
    });
    expect(serverDirectives('// x\n"use server";\nexport async function a() {}')).toEqual({
      fileLevel: true,
      inline: 0,
    });
    expect(serverDirectives('export async function a() {\n  "use server";\n}')).toEqual({
      fileLevel: false,
      inline: 1,
    });
  });

  it("finds the actions (sanity) and each is listed exactly once", () => {
    expect(actions.size).toBeGreaterThanOrEqual(Object.keys(CALLS).length);
    const unlisted = [...actions.keys()].filter((k) => !(k in CALLS) && !(k in EXEMPT));
    expect(unlisted, "a new server action needs a demo guard and an entry in CALLS (or EXEMPT)").toEqual([]);
    const stale = [...Object.keys(CALLS), ...Object.keys(EXEMPT)].filter((k) => !actions.has(k));
    expect(stale).toEqual([]);
    expect(Object.keys(CALLS).filter((k) => k in EXEMPT)).toEqual([]);
  });

  for (const key of Object.keys(CALLS)) {
    it(`${key} → READ_ONLY_DEMO, nothing written`, async () => {
      const action = actions.get(key);
      const args = CALLS[key];
      if (!action || !args) throw new Error(`missing ${key}`);
      const before = tenantState();
      const result = await action(...args());
      expect(isRefusal(result), JSON.stringify(result)).toBe(true);
      expect(tenantState()).toEqual(before);
    });
  }
});

// ---------------------------------------------------------------------------------------------
// Route handlers

const MUTATING = ["POST", "PUT", "PATCH", "DELETE"] as const;

type Handler = (
  request: Request,
  ctx: { params: Promise<Record<string, string | string[]>> },
) => Promise<Response>;

/** How to call each mutating route as a demo session (same origin, so only the demo guard refuses). */
const ROUTE_CALLS: Record<string, { request: () => Request; params: Record<string, string> }> = {
  "api/media POST": {
    request: () =>
      new Request(`${ORIGIN}/api/media`, {
        method: "POST",
        headers: { origin: ORIGIN, "content-type": "image/jpeg" },
        body: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
      }),
    params: {},
  },
  "api/media/[id] DELETE": {
    request: () =>
      new Request(`${ORIGIN}/api/media/media-1`, { method: "DELETE", headers: { origin: ORIGIN } }),
    params: { id: "media-1" },
  },
};

const ROUTE_EXEMPT: Record<string, string> = {
  "api/auth/[...all] POST":
    "Better Auth: the demo plugin's before-hook refuses every state-changing endpoint (demo-auth.test.ts)",
  "api/mcp POST":
    "bearer tokens, not the cookie session; a demo account's token gets read-only services (mcp-route.test.ts)",
  "api/mcp DELETE": "MCP session end: no state (the transport is stateless)",
};

function routeFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return routeFiles(path);
    return /^route\.(ts|tsx|js)$/.test(entry.name) ? [path] : [];
  });
}

/** `export const POST`, `export async function POST`, `export { POST }`, `export { h as POST }`, re-exports. */
function exportsMethod(source: string, method: string): boolean {
  if (new RegExp(`export\\s+(?:const|let|var|async\\s+function|function)\\s+${method}\\b`).test(source))
    return true;
  return [...source.matchAll(/export\s*(?:type\s*)?\{([^}]*)\}/g)].some((m) =>
    (m[1] ?? "")
      .split(",")
      .some((part) => new RegExp(`(?:^|\\s)(?:\\w+\\s+as\\s+)?${method}\\s*$`).test(part.trim())),
  );
}

function mutatingRoutes(): Array<{ key: string; file: string; method: string }> {
  const appDir = join(WEB_ROOT, "app");
  return routeFiles(appDir).flatMap((file) => {
    const source = readFileSync(file, "utf8");
    const route = relative(appDir, file).replace(/\/route\.(ts|tsx|js)$/, "");
    return MUTATING.filter((method) => exportsMethod(source, method)).map((method) => ({
      key: `${route} ${method}`,
      file: relative(WEB_ROOT, file),
      method,
    }));
  });
}

describe("every mutating route refuses a demo session (spec 09 D5)", () => {
  const routes = mutatingRoutes();

  it("route exports are found in every form", () => {
    expect(exportsMethod("export const POST = h;", "POST")).toBe(true);
    expect(exportsMethod("export async function DELETE() {}", "DELETE")).toBe(true);
    expect(exportsMethod("export { handler as POST, GET };", "POST")).toBe(true);
    expect(exportsMethod("export { GET, PUT } from './x';", "PUT")).toBe(true);
    expect(exportsMethod("export { GET };", "POST")).toBe(false);
    expect(exportsMethod("export { POSTAL as GET };", "POST")).toBe(false);
  });

  it("each mutating route is listed exactly once", () => {
    const keys = routes.map((r) => r.key);
    expect(keys.length).toBeGreaterThan(0);
    const unlisted = keys.filter((k) => !(k in ROUTE_CALLS) && !(k in ROUTE_EXEMPT));
    expect(
      unlisted,
      "a new mutating route needs a demo guard and an entry in ROUTE_CALLS (or ROUTE_EXEMPT)",
    ).toEqual([]);
    const stale = [...Object.keys(ROUTE_CALLS), ...Object.keys(ROUTE_EXEMPT)].filter(
      (k) => !keys.includes(k),
    );
    expect(stale).toEqual([]);
  });

  for (const { key, file, method } of routes.filter((r) => r.key in ROUTE_CALLS)) {
    it(`${key} → 403, nothing written`, async () => {
      const call = ROUTE_CALLS[key];
      if (!call) throw new Error(`missing ${key}`);
      const mod = (await import(/* @vite-ignore */ join(WEB_ROOT, file))) as Record<string, unknown>;
      const handler = mod[method] as Handler;
      const before = tenantState();
      const res = await handler(call.request(), { params: Promise.resolve(call.params) });
      expect(res.status).toBe(403);
      expect(tenantState()).toEqual(before);
      expect(readdirSync(mediaDir)).toEqual([]);
    });
  }
});
