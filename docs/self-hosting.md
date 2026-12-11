# Run your own Kibako

Kibako is self-hosted: you run your own copy, and your notes live in a database you own. A copy is for one person. The first account you create owns it, and sign-up then closes.

## Pick a setup

| Setup | What you need | Works with |
| --- | --- | --- |
| [One click on Vercel](#one-click-on-vercel) (recommended) | A free Vercel account | Every assistant, including web and phone apps |
| [Your own server](#your-own-server) | A machine that stays on, Postgres 16+, a domain or tunnel | Every assistant |
| [Just your laptop](#just-your-laptop) | Node 22 and pnpm | Claude Code, Cursor or VS Code on that laptop |

Why do web and phone apps need a public address? Their connectors (Claude's, ChatGPT's) are called from the assistant's servers, not from your phone or browser, so they can't reach `localhost` or a private network. That includes Claude Desktop's connectors.

## One click on Vercel

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fkding60%2Fkibako&project-name=kibako&repository-name=kibako&root-directory=apps%2Fweb&build-command=pnpm%20run%20vercel-build&env=BETTER_AUTH_SECRET%2CCRON_SECRET&envDescription=Two%20random%20secrets%3A%20BETTER_AUTH_SECRET%20signs%20your%20sessions%2C%20CRON_SECRET%20guards%20the%20daily%20photo%20clean-up.%20Make%20each%20with%3A%20openssl%20rand%20-base64%2032&envLink=https%3A%2F%2Fgithub.com%2Fkding60%2Fkibako%2Fblob%2Fmain%2Fdocs%2Fself-hosting.md%23one-click-on-vercel&stores=%5B%7B%22type%22%3A%22integration%22%2C%22integrationSlug%22%3A%22neon%22%2C%22productSlug%22%3A%22neon%22%2C%22protocol%22%3A%22storage%22%7D%2C%7B%22type%22%3A%22blob%22%2C%22access%22%3A%22private%22%7D%5D)

The button copies Kibako into your GitHub account and creates a Vercel project with:

- a **Neon Postgres** database (through the Vercel Marketplace, no separate sign-up);
- a **private Vercel Blob** store for recipe photos.

1. **Click the button** and sign in to Vercel with GitHub.
2. **Fill in two secrets.** `BETTER_AUTH_SECRET` signs your sessions; `CRON_SECRET` guards the daily photo clean-up, which removes photos you uploaded but never saved, and old ones kept only for undo. Any random text works: on a Mac or Linux, run `openssl rand -base64 32` once for each.
3. **Deploy.** The build sets up the database tables, then builds the app. It takes a few minutes.
4. **Open your site straight away** and create your account on the "Set up your Kibako" page. The first account becomes the owner and sign-up closes, so don't leave a fresh deployment unclaimed.
5. **Connect your assistant.** Settings → "Connect an assistant" shows your server URL. See [connecting an assistant](mcp-setup.md).

The app's address is your project's production domain (`https://<project>.vercel.app`, or your own domain once you add one). Kibako picks it up by itself. Set `APP_URL` only if you serve it from somewhere else.

### Recommended after the first deploy

- **A passkey.** Settings → Sign-in → "Add a passkey". You can then sign in with your fingerprint, face or device PIN.
- **GitHub sign-in (optional).** Create a GitHub OAuth app with the callback URL `https://<your-domain>/api/auth/callback/github` and set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`.

### Updating

On GitHub, open your copy of the repository and choose **Sync fork**. Vercel deploys the new version, and the build applies any new database changes before the app starts.

Only production deploys change the database. Preview deployments (from a pull request or another branch) build the app but leave the database alone, so an unmerged change can never alter your notes' tables.

## Photo storage

Kibako supports three places for photos. All three keep them private: only you, signed in, can see your photos.

| Store | Set with | Good for | How photos reach your browser |
| --- | --- | --- | --- |
| Vercel Blob | Connect a **private** Blob store (the button does it) | Vercel, with nothing else to set up | Through the app, then cached by your browser |
| Cloudflare R2 | `MEDIA_STORE=r2` and four `R2_*` variables ([setup](deploying.md#3-photo-storage-cloudflare-r2)) | Any host; lots of photos | A short-lived direct link to the bucket |
| Local disk | `MEDIA_STORE=local` (the default without Blob) | Your own server or laptop | Through the app |

The difference you might notice is small. With R2, the first time a photo loads it comes straight from Cloudflare; with Blob or local disk it passes through the app once and your browser keeps it for an hour after that. For one person's recipe box either is fine. R2 is worth the extra setup if you run Kibako somewhere other than Vercel and don't want photos on that server's disk.

On Vercel, local disk does not work: the server's disk is wiped between requests.

## Your own server

Any machine that stays on: a small VPS, a home server, Railway or Fly with a volume.

1. **Postgres 16 or later.** Create a database and note its connection string.
2. **Build:**

   ```bash
   pnpm install
   pnpm build
   ```

3. **Configure** `apps/web/.env.local` from [`.env.example`](../.env.example):
   - `DATABASE_URL`: your database;
   - `BETTER_AUTH_SECRET`: `openssl rand -base64 32`;
   - `APP_URL` and `BETTER_AUTH_URL`: the public `https://` address you will reach it at;
   - `MEDIA_STORE=local` and `MEDIA_LOCAL_DIR`: a folder that survives restarts (and gets backed up).
4. **Set up the tables**, then start:

   ```bash
   DATABASE_URL=<your database> pnpm db:migrate
   pnpm --filter @app/web start
   ```

   Run `pnpm db:migrate` again after each update.

5. **Give it HTTPS.** Assistants connect only over `https://` (except on `localhost`). Put a reverse proxy in front (Caddy gets certificates by itself), or use Cloudflare Tunnel or Tailscale Funnel if you'd rather not open a port.
6. **Schedule photo clean-up** once a day: `pnpm media:gc` with the same environment.
7. **Open the site and create your account** before anyone else can.

### Backups

Back up the database (`pg_dump`) and, with local photo storage, the `MEDIA_LOCAL_DIR` folder. Undo in Kibako protects you from your assistant's mistakes, not from losing the server. On Neon, point-in-time restore is built in.

## Just your laptop

Follow [Run it locally](../README.md#run-it-locally). Everything stays on your machine, and Claude Code, Cursor or VS Code on the same laptop can connect to `http://localhost:3000/api/mcp`. Web and phone apps can't reach it.

## Sign-in and safety

- **One owner.** In production, sign-up is open only until the first account exists (`SIGN_UP=owner`, the default). To let other people make accounts on your server, set `SIGN_UP=open` and read [hosting for several people](deploying.md) first: it uses a separate restricted database role.
- **Passkeys** are the easiest strong sign-in. Your password keeps working alongside them.
- **Approving the assistant's access.** The first time an assistant connects, you sign in and approve it on a consent screen. Only approve requests you started yourself.
- **What your assistant reads back.** Recipes saved from web pages are text from strangers. Kibako never lets an assistant overwrite or remove anything without you, but if your assistant also has tools that send email or post messages, be careful what you ask it to do with what it reads here.

## Rather not run it yourself?

There is no hosted Kibako yet. If you'd use one, [say so in Discussions](https://github.com/kding60/kibako/discussions): it decides whether there will be.
