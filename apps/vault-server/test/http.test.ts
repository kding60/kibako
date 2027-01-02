import { createHash } from "node:crypto";
import { StaleFileError, type VaultFiles } from "@core/vault";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { beforeEach, describe, expect, it } from "vitest";
import { createHttpServer } from "../src/http.ts";

const URL_ = "https://vault.example";
const KEY = "k".repeat(40);
const BACK = "https://claude.ai/api/mcp/auth_callback";
const VERIFIER = "v".repeat(50);
const CHALLENGE = createHash("sha256").update(VERIFIER).digest("base64url");
const TYPE =
  "# Memory\n\nWhat to remember.\n\n```yaml\nname: Memory\nfolder: memory\nfields:\n  always_know: { type: checkbox, pin: true }\nsections:\n  Details: text\n```\n";

let notes: Map<string, string>;
let clock: number;
let handle: (request: Request) => Promise<Response>;
const files: VaultFiles = {
  read: async () => ({ notes: new Map(notes), others: [] }),
  write: async ({ path, text, previous }) => {
    if ((notes.get(path) ?? null) !== previous) throw new StaleFileError();
    notes.set(path, text);
  },
};

beforeEach(() => {
  clock = Date.now();
  notes = new Map([
    ["_types/memory.md", TYPE],
    ["memory/Vegetarian.md", "---\nkibako: memory\nalways_know: true\n---\n"],
    ["bank.md", "secret savings"],
  ]);
  handle = createHttpServer({ url: URL_, key: KEY, files, now: () => clock });
});

const post = (path: string, body: Record<string, string>) =>
  handle(new Request(`${URL_}${path}`, { method: "POST", body: new URLSearchParams(body) }));
const register = (redirect: string) =>
  handle(
    new Request(`${URL_}/register`, {
      method: "POST",
      body: JSON.stringify({ client_name: "<b>Claude</b>", redirect_uris: [redirect] }),
    }),
  );
async function request(extra: Record<string, string> = {}) {
  const { client_id } = (await (await register(BACK)).json()) as { client_id: string };
  return {
    client_id,
    redirect_uri: BACK,
    response_type: "code",
    code_challenge: CHALLENGE,
    code_challenge_method: "S256",
    state: "s1",
    ...extra,
  };
}
async function codeFor(params: Record<string, string>) {
  const res = await post("/authorize", { ...params, key: KEY });
  expect(res.status).toBe(303);
  return new URL(res.headers.get("location") ?? "").searchParams.get("code") ?? "";
}
const exchange = (params: Record<string, string>, code: string, verifier = VERIFIER) =>
  post("/token", {
    grant_type: "authorization_code",
    code,
    client_id: params.client_id ?? "",
    redirect_uri: BACK,
    code_verifier: verifier,
  });
async function signIn() {
  const params = await request();
  const res = await exchange(params, await codeFor(params));
  return { params, tokens: (await res.json()) as { access_token: string; refresh_token: string } };
}

describe("sign-in", () => {
  it("points an unknown caller at the sign-in", async () => {
    const res = await handle(new Request(`${URL_}/mcp`, { method: "POST", body: "{}" }));
    expect(res.status).toBe(401);
    const meta = /resource_metadata="([^"]+)"/.exec(res.headers.get("www-authenticate") ?? "")?.[1] ?? "";
    expect(await (await handle(new Request(meta))).json()).toMatchObject({
      resource: `${URL_}/mcp`,
      authorization_servers: [URL_],
    });
  });

  it("shows who asks and where the person is sent back, escaped, in no one else's frame", async () => {
    const res = await handle(new Request(`${URL_}/authorize?${new URLSearchParams(await request())}`));
    const html = await res.text();
    expect(html).toContain("claude.ai");
    expect(html).not.toContain("<b>Claude");
    expect(res.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("says what the person lets in: one that only suggests, or one that changes notes itself", async () => {
    const asked = async () =>
      (await handle(new Request(`${URL_}/authorize?${new URLSearchParams(await request())}`))).text();
    expect(await asked()).toContain("suggest changes");
    handle = createHttpServer({ url: URL_, key: KEY, files, now: () => clock, direct: true });
    expect(await asked()).toContain("change what is in them without asking you first");
  });

  it("gives nothing without the owner's key", async () => {
    const res = await post("/authorize", { ...(await request()), key: "wrong" });
    expect(res.status).toBe(401);
    expect(res.headers.get("location")).toBeNull();
  });

  it.each([
    "https://evil.example/cb",
    "https://claude.ai.evil.example/cb",
    "http://claude.ai/cb",
    "javascript:alert(1)",
  ])("does not register an app at %s", async (uri) => expect((await register(uri)).status).toBe(400));

  it("sends the code only to the registered address", async () => {
    const res = await post("/authorize", {
      ...(await request({ redirect_uri: "https://claude.ai/other" })),
      key: KEY,
    });
    expect(res.status).toBe(400);
  });

  it("takes a code once, soon, and only with its verifier", async () => {
    const params = await request();
    expect((await exchange(params, await codeFor(params), "w".repeat(50))).status).toBe(400);
    const code = await codeFor(params);
    expect((await exchange(params, code)).status).toBe(200);
    expect((await exchange(params, code)).status).toBe(400);
    const late = await codeFor(params);
    clock += 61_000;
    expect((await exchange(params, late)).status).toBe(400);
  });

  it("keeps the kinds of token apart, and a new key signs everyone out", async () => {
    const { params, tokens } = await signIn();
    const call = (token: string, on = handle) =>
      on(
        new Request(`${URL_}/mcp`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: "{}",
        }),
      );
    expect((await call(tokens.access_token)).status).not.toBe(401);
    expect((await call(tokens.refresh_token)).status).toBe(401);
    expect((await call(params.client_id)).status).toBe(401);
    expect((await call(`${tokens.access_token}x`)).status).toBe(401);
    const other = createHttpServer({ url: URL_, key: "n".repeat(40), files });
    expect((await call(tokens.access_token, other)).status).toBe(401);
    clock += 3601_000;
    expect((await call(tokens.access_token)).status).toBe(401);
    const again = await post("/token", { grant_type: "refresh_token", refresh_token: tokens.refresh_token });
    expect(again.status).toBe(200);
  });

  it("refuses a short key", () => {
    expect(() => createHttpServer({ url: URL_, key: "short", files })).toThrow(/32/);
  });
});

it("serves the vault to a signed-in assistant", async () => {
  const { tokens } = await signIn();
  const client = new Client({ name: "claude-web", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${URL_}/mcp`), {
      fetch: (url, init) => handle(new Request(url, init)),
      requestInit: { headers: { Authorization: `Bearer ${tokens.access_token}` } },
    }),
  );
  expect(client.getInstructions()).toContain("- Vegetarian");
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = await client.callTool({ name, arguments: args });
    return { error: r.isError === true, text: (r.content as { text: string }[])[0]?.text ?? "" };
  };
  expect((await call("list_types", {})).text).toBe("- memory (Memory, 1): What to remember.");
  expect((await call("list_types", { type: "memory" })).text).toContain("folder: memory");
  expect((await call("search_notes", { query: "savings" })).text).toBe("No notes match.");
  expect(await call("read_note", { path: "bank.md" })).toMatchObject({ error: true });
  expect(
    (
      await call("create_note", {
        type: "memory",
        name: "Boiler",
        text: "---\nkibako: memory\n---\n## Details\nFixed.\n",
      })
    ).text,
  ).toBe("Saved memory/Boiler.md.");
  expect(
    (await call("change_note", { path: "memory/Boiler.md", old_text: "Fixed.", new_text: "Broken." })).text,
  ).toContain("waits for the user");
  expect(notes.get("memory/Boiler.md")).toContain("Fixed.");
  expect([...notes].find(([p]) => p.startsWith("_suggestions/"))?.[1]).toContain('from: "<b>Claude</b>"');
  await client.close();
});
