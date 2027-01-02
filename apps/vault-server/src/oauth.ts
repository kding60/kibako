// Sign-in for one person. Assistants register themselves, the owner approves each one by entering the
// server's key, and every code and token is a signed statement, so there is no database. Changing the
// key signs every assistant out.
import { createHash, createHmac, hkdfSync, timingSafeEqual } from "node:crypto";
import * as z from "zod";

export const MIN_KEY = 32;
const CODE_SECONDS = 60;
const ACCESS_SECONDS = 60 * 60;
const REFRESH_SECONDS = 90 * 24 * 60 * 60;
/** Apps whose sign-in may be sent back to them. Anyone can register, so the list keeps look-alikes out. */
const KNOWN_HOSTS = ["claude.ai", "claude.com", "chatgpt.com"];
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

const clientSchema = z.object({
  t: z.literal("client"),
  name: z.string(),
  redirects: z.array(z.string()),
});
const codeSchema = z.object({
  t: z.literal("code"),
  client: z.string(),
  name: z.string(),
  redirect: z.string(),
  challenge: z.string(),
  id: z.string(),
  exp: z.number(),
});
const tokenSchema = z.object({
  t: z.enum(["access", "refresh"]),
  client: z.string(),
  name: z.string(),
  exp: z.number(),
});

export interface OAuthOptions {
  /** The server's own address, without a trailing slash. */
  url: string;
  key: string;
  /** More hosts an assistant may sign in from. */
  redirectHosts?: readonly string[];
  /** Assistants change what is there without asking, which the person is told before they let one in. */
  direct?: boolean;
  now?: () => number;
}

const sha256 = (text: string) => createHash("sha256").update(text).digest();
const same = (a: string, b: string) => timingSafeEqual(sha256(a), sha256(b));
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const oauthError = (error: string, description: string, status = 400) =>
  json({ error, error_description: description }, status);

export function createOAuth(options: OAuthOptions) {
  if (options.key.length < MIN_KEY) throw new Error(`KIBAKO_KEY must be at least ${MIN_KEY} characters`);
  const { url } = options;
  const resource = `${url}/mcp`;
  const seconds = () => Math.floor((options.now?.() ?? Date.now()) / 1000);
  const secret = Buffer.from(hkdfSync("sha256", options.key, "", "kibako-vault-server tokens v1", 32));
  /** Codes already exchanged on this instance; elsewhere the 60 seconds and PKCE still hold. */
  const used = new Map<string, number>();

  const mac = (body: string) => createHmac("sha256", secret).update(body).digest("base64url");
  const sign = (payload: object) => {
    const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
    return `${body}.${mac(body)}`;
  };
  function open<T>(token: string, schema: z.ZodType<T>): T | null {
    const [body = "", signature = "", ...rest] = token.split(".");
    if (rest.length > 0 || !same(signature, mac(body))) return null;
    const parsed = schema.safeParse(JSON.parse(Buffer.from(body, "base64url").toString("utf8")));
    return parsed.success ? parsed.data : null;
  }

  function redirectAllowed(uri: string): boolean {
    if (!URL.canParse(uri)) return false;
    const u = new URL(uri);
    if (u.username || u.password || u.hash) return false;
    if (u.protocol === "http:") return LOOPBACK.has(u.hostname);
    return u.protocol === "https:" && [...KNOWN_HOSTS, ...(options.redirectHosts ?? [])].includes(u.host);
  }

  async function register(request: Request): Promise<Response> {
    const body = z
      .object({
        client_name: z.string().optional(),
        redirect_uris: z.array(z.string().max(500)).min(1).max(10),
      })
      .safeParse(await request.json().catch(() => null));
    if (!body.success) return oauthError("invalid_client_metadata", "redirect_uris is required");
    const redirects = body.data.redirect_uris;
    if (!redirects.every(redirectAllowed))
      return oauthError(
        "invalid_redirect_uri",
        "This server does not know that app. Add its host to KIBAKO_REDIRECT_HOSTS to allow it.",
      );
    const name =
      (body.data.client_name ?? "")
        .replace(/[\p{Cc}\s]+/gu, " ")
        .trim()
        .slice(0, 60) || "An assistant";
    return json(
      {
        client_id: sign({ t: "client", name, redirects }),
        client_name: name,
        redirect_uris: redirects,
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      },
      201,
    );
  }

  /** The request to approve; a string is why it can't be, for the person to read. */
  function authorizationOf(p: URLSearchParams) {
    const clientId = p.get("client_id") ?? "";
    const client = open(clientId, clientSchema);
    if (!client)
      return "This assistant is not registered here any more. Remove the connection and add it again.";
    const redirect =
      p.get("redirect_uri") ?? (client.redirects.length === 1 ? client.redirects[0] : undefined);
    if (!redirect || !client.redirects.includes(redirect) || !redirectAllowed(redirect))
      return "The address to return to is not the one this assistant registered.";
    const challenge = p.get("code_challenge") ?? "";
    if (
      p.get("response_type") !== "code" ||
      p.get("code_challenge_method") !== "S256" ||
      !/^[\w-]{43}$/.test(challenge)
    )
      return "The assistant's sign-in request is incomplete.";
    const wanted = p.get("resource");
    if (wanted !== null && wanted.replace(/\/$/, "") !== resource && wanted.replace(/\/$/, "") !== url)
      return "The assistant asked for access to another server.";
    return { clientId, client, redirect, challenge, state: p.get("state") };
  }

  function page(body: string, status: number, formTo = ""): Response {
    const style =
      "body{font:17px/1.5 system-ui,sans-serif;max-width:26rem;margin:12vh auto;padding:0 1.25rem;color:#2b261d;background:#f5f1e6}h1{font-size:1.4rem}input{font:inherit;width:100%;box-sizing:border-box;padding:.6rem;border:1px solid #a89f8c;border-radius:.4rem;background:#fffdf8}button{font:inherit;margin-top:1rem;padding:.6rem 1.2rem;border:0;border-radius:.4rem;background:#2f5a3c;color:#fff}.bad{color:#9a2c1c}@media(prefers-color-scheme:dark){body{color:#ece5d6;background:#1f1b15}input{background:#2a251d;color:inherit}}";
    const hash = createHash("sha256").update(style).digest("base64");
    return new Response(
      `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Kibako</title><style>${style}</style><body>${body}</body></html>`,
      {
        status,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
          "X-Frame-Options": "DENY",
          "Content-Security-Policy": `default-src 'none'; style-src 'sha256-${hash}'; form-action 'self' ${formTo}; frame-ancestors 'none'; base-uri 'none'`,
        },
      },
    );
  }

  function askForKey(p: URLSearchParams, wrong: boolean): Response {
    const asked = authorizationOf(p);
    if (typeof asked === "string") return page(`<h1>Can't connect</h1><p>${escapeHtml(asked)}</p>`, 400);
    const to = new URL(asked.redirect);
    const hidden = [...p]
      .filter(([k]) => k !== "key")
      .map(([k, v]) => `<input type="hidden" name="${escapeHtml(k)}" value="${escapeHtml(v)}">`)
      .join("");
    return page(
      `<h1>Let ${escapeHtml(asked.client.name)} use your notes?</h1>
<p>It will be able to read your Kibako notes, add to them, and ${options.direct ? "change what is in them without asking you first" : "suggest changes"}. You will be sent back to <strong>${escapeHtml(to.host)}</strong>.</p>
<p>Only continue if you just asked to connect it.</p>
<form method="post" action="${escapeHtml(`${url}/authorize`)}">${hidden}
<label>Your server key<br><input type="password" name="key" autocomplete="current-password" required autofocus></label>
${wrong ? '<p class="bad">That is not the key.</p>' : ""}<button>Connect</button></form>`,
      wrong ? 401 : 200,
      to.origin,
    );
  }

  async function approve(request: Request): Promise<Response> {
    const p = new URLSearchParams(await request.text());
    const asked = authorizationOf(p);
    if (typeof asked === "string") return askForKey(p, false);
    if (!same(p.get("key") ?? "", options.key)) {
      await new Promise((r) => setTimeout(r, 500));
      return askForKey(p, true);
    }
    const to = new URL(asked.redirect);
    to.searchParams.set(
      "code",
      sign({
        t: "code",
        client: asked.clientId,
        name: asked.client.name,
        redirect: asked.redirect,
        challenge: asked.challenge,
        id: crypto.randomUUID(),
        exp: seconds() + CODE_SECONDS,
      }),
    );
    if (asked.state !== null) to.searchParams.set("state", asked.state);
    to.searchParams.set("iss", url);
    return new Response(null, { status: 303, headers: { Location: to.href, "Cache-Control": "no-store" } });
  }

  function issue(client: string, name: string): Response {
    const now = seconds();
    return json({
      access_token: sign({ t: "access", client, name, exp: now + ACCESS_SECONDS }),
      token_type: "Bearer",
      expires_in: ACCESS_SECONDS,
      refresh_token: sign({ t: "refresh", client, name, exp: now + REFRESH_SECONDS }),
      scope: "notes",
    });
  }

  async function token(request: Request): Promise<Response> {
    const p = new URLSearchParams(await request.text());
    const now = seconds();
    if (p.get("grant_type") === "authorization_code") {
      const code = open(p.get("code") ?? "", codeSchema);
      for (const [id, exp] of used) if (exp < now) used.delete(id);
      const verifier = p.get("code_verifier") ?? "";
      if (
        !code ||
        code.exp < now ||
        used.has(code.id) ||
        code.client !== p.get("client_id") ||
        code.redirect !== (p.get("redirect_uri") ?? code.redirect) ||
        !/^[\w.~-]{43,128}$/.test(verifier) ||
        !same(sha256(verifier).toString("base64url"), code.challenge)
      )
        return oauthError("invalid_grant", "The code is wrong or has expired");
      used.set(code.id, code.exp);
      return issue(code.client, code.name);
    }
    if (p.get("grant_type") === "refresh_token") {
      const old = open(p.get("refresh_token") ?? "", tokenSchema);
      const client = p.get("client_id");
      if (old?.t !== "refresh" || old.exp < now || (client !== null && client !== old.client))
        return oauthError("invalid_grant", "Sign in again");
      return issue(old.client, old.name);
    }
    return oauthError("unsupported_grant_type", "Use authorization_code or refresh_token");
  }

  return {
    /** The assistant behind a request, or null without a valid access token. */
    verify(request: Request): { name: string } | null {
      const bearer = /^Bearer (\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
      const claims = bearer ? open(bearer, tokenSchema) : null;
      return claims?.t === "access" && claims.exp >= seconds() ? { name: claims.name } : null;
    },
    challenge(): Response {
      return new Response(JSON.stringify({ error: "invalid_token" }), {
        status: 401,
        headers: {
          "Content-Type": "application/json",
          "WWW-Authenticate": `Bearer resource_metadata="${url}/.well-known/oauth-protected-resource/mcp", scope="notes"`,
        },
      });
    },
    /** Answers the sign-in addresses; null for any other. */
    async handle(request: Request, path: string): Promise<Response | null> {
      const { method } = request;
      if (method === "GET" && /^\/\.well-known\/oauth-protected-resource(\/mcp)?$/.test(path))
        return json({
          resource,
          authorization_servers: [url],
          scopes_supported: ["notes"],
          bearer_methods_supported: ["header"],
        });
      if (method === "GET" && path === "/.well-known/oauth-authorization-server")
        return json({
          issuer: url,
          authorization_endpoint: `${url}/authorize`,
          token_endpoint: `${url}/token`,
          registration_endpoint: `${url}/register`,
          scopes_supported: ["notes"],
          response_types_supported: ["code"],
          grant_types_supported: ["authorization_code", "refresh_token"],
          code_challenge_methods_supported: ["S256"],
          token_endpoint_auth_methods_supported: ["none"],
          authorization_response_iss_parameter_supported: true,
        });
      if (path === "/register" && method === "POST") return register(request);
      if (path === "/authorize" && method === "GET")
        return askForKey(new URL(request.url).searchParams, false);
      if (path === "/authorize" && method === "POST") return approve(request);
      if (path === "/token" && method === "POST") return token(request);
      return null;
    },
  };
}
