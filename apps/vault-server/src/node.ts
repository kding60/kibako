// The hosted server on Node: `node server.mjs` listens on PORT, and Vercel calls the default export.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import * as z from "zod";
import { gitHubFiles } from "./github.ts";
import { createHttpServer } from "./http.ts";
import { MIN_KEY } from "./oauth.ts";

const MAX_BODY = 1_000_000;
const METHODS = new Set(["GET", "HEAD", "POST", "DELETE", "OPTIONS"]);

const envSchema = z.object({
  /** This server's public address. */
  KIBAKO_URL: z.url({ protocol: /^https?$/ }).transform((u) => u.replace(/\/+$/, "")),
  /** What the owner types to connect an assistant. */
  KIBAKO_KEY: z.string().min(MIN_KEY),
  VAULT_REPO: z.string().regex(/^[\w.-]+\/[\w.-]+$/, "Write owner/name"),
  VAULT_BRANCH: z.string().min(1).optional(),
  GITHUB_TOKEN: z.string().min(1),
  /** Whether assistants change what is there without asking. */
  KIBAKO_DIRECT: z.enum(["on", "off"]).default("off"),
  KIBAKO_REDIRECT_HOSTS: z
    .string()
    .optional()
    .transform((s) =>
      (s ?? "")
        .split(",")
        .map((h) => h.trim())
        .filter(Boolean),
    ),
});

function fromEnv(): (request: Request) => Promise<Response> {
  const env = envSchema.safeParse(process.env);
  if (!env.success) throw new Error(`Settings: ${z.prettifyError(env.error)}`);
  const e = env.data;
  return createHttpServer({
    url: e.KIBAKO_URL,
    key: e.KIBAKO_KEY,
    redirectHosts: e.KIBAKO_REDIRECT_HOSTS,
    direct: e.KIBAKO_DIRECT === "on",
    files: gitHubFiles({
      repo: e.VAULT_REPO,
      token: e.GITHUB_TOKEN,
      ...(e.VAULT_BRANCH ? { branch: e.VAULT_BRANCH } : {}),
    }),
  });
}

async function bodyOf(req: IncomingMessage): Promise<Buffer | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export function toNode(handle: (request: Request) => Promise<Response>) {
  const answer = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const method = req.method ?? "GET";
    if (!METHODS.has(method)) {
      res.writeHead(405).end();
      return;
    }
    const body = method === "GET" || method === "HEAD" ? undefined : await bodyOf(req);
    if (body === null) {
      res.writeHead(413).end();
      return;
    }
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers))
      if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
    const path = req.url?.startsWith("/") ? req.url : "/";
    const response = await handle(
      new Request(`http://localhost${path}`, {
        method,
        headers,
        ...(body ? { body: new Uint8Array(body) } : {}),
      }),
    );
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body)
      await pipeline(Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]), res);
    else res.end();
  };
  // A caller that hangs up, or sends something that is not a request, costs that request alone.
  return (req: IncomingMessage, res: ServerResponse): Promise<void> =>
    answer(req, res).catch((error: unknown) => {
      if (!req.destroyed && !res.destroyed) console.error("[vault]", error);
      if (res.headersSent || res.destroyed) res.destroy();
      else res.writeHead(400).end();
    });
}

let serve: ReturnType<typeof toNode> | undefined;
export default function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  serve ??= toNode(fromEnv());
  return serve(req, res);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  serve = toNode(fromEnv());
  const port = Number(process.env.PORT ?? 8787);
  createServer((req, res) => void handler(req, res)).listen(port, () => {
    console.log(`Kibako vault server on port ${port}`);
  });
}
