# Connecting an MCP client

The app exposes one MCP endpoint: **`<APP_URL>/api/mcp`** (Streamable HTTP, stateless). It is protected by OAuth 2.1: clients discover the authorization server from the 401 response (`WWW-Authenticate: Bearer resource_metadata=…`), register themselves (dynamic client registration), and send you through sign-in and a consent screen in the browser. No API keys to copy.

| Environment | MCP URL |
| --- | --- |
| Local dev (`pnpm db:dev` + `pnpm dev`) | `http://localhost:3000/api/mcp` |
| Deployed | `https://<your-domain>/api/mcp` (must be HTTPS) |

## Local dev quick start

```bash
pnpm install
pnpm db:dev                       # terminal 1: local Postgres (PGlite) on 127.0.0.1:5433
cp .env.example apps/web/.env.local   # then set BETTER_AUTH_SECRET (openssl rand -base64 32)
pnpm dev                          # terminal 2: http://localhost:3000
```

Create an account at `http://localhost:3000/sign-up` (or let the first MCP connection send you there).

## Claude Code

```bash
claude mcp add --transport http kibako http://localhost:3000/api/mcp
# deployed:
claude mcp add --transport http kibako https://<your-domain>/api/mcp
```

Then run `/mcp` in Claude Code, pick `kibako` and choose **Authenticate**. A browser window opens: sign in (or create an account), review the consent screen and click **Approve**. Use `--scope user` to make the server available in every project.

## Claude.ai (custom connector)

Claude.ai connects from Anthropic's servers, so the app must be reachable over public HTTPS (a deployment, or a tunnel such as `cloudflared tunnel --url http://localhost:3000` with `APP_URL` / `BETTER_AUTH_URL` set to the tunnel URL).

1. Settings → Connectors → **Add custom connector**.
2. Name: `Kibako`; URL: `https://<your-domain>/api/mcp`. Leave the OAuth client ID/secret empty (the connector registers itself).
3. Click **Connect**, sign in, and **Approve** on the consent screen.

Hosts that support MCP Apps (and speak MCP 2026-07-28) additionally get the UI-only `resolve_pending` tool used by the record preview card, but only once the user has turned on "Allow approving suggestions from chat" in Settings (off by default); everyone else approves staged changes on the web **Suggestions** page.

## What the assistant can do

Seven tools: `get_context`, `get_schema`, `search_records`, `get_record`, `upsert_record`, `delete_record`, `revert_record`. Writes are validated; depending on each pack's capture mode (Settings) they are applied immediately or staged in Suggestions, and anything that overwrites or removes data, every deletion, and risky reverts always wait for your approval. Every applied change can be undone from the record's history page.

## Memory across AI apps

The Memory pack holds what you want any assistant to know. Pin a memory ("Always know") and it reaches an assistant two ways: in the server's instructions, which most apps show the model when a conversation starts, and from `get_context`, which the instructions ask it to call. A server cannot force either, so if an app ignores both, paste the line from Settings → Connect an assistant into its custom instructions. Every AI app you connect can read your memories. Assistants cannot pin or unpin, and any change they make to a pinned memory waits in Suggestions.

## Troubleshooting

- **401 loop / "invalid_token"**: `APP_URL` must be exactly the origin the client uses (scheme, host and port); tokens are bound to `<APP_URL>/api/mcp`.
- **Discovery**: `curl <APP_URL>/.well-known/oauth-protected-resource/api/mcp` and `curl <APP_URL>/.well-known/oauth-authorization-server/api/auth` should both return JSON.
- **Local env changes** (e.g. a new `APP_URL`) require re-authenticating the client, because existing tokens are bound to the old resource URL.
