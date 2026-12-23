# Kibako

Kibako (木箱, "wooden box") is a second brain that your AI assistant keeps for you. Tell Claude, ChatGPT or any other MCP client about a recipe you loved or a friend's news, and it tucks it away in the right place as a tidy, typed record: the recipes you cook, the little things that matter to the people you care about, and more kinds of records to come. You browse, edit, approve and undo everything in a calm dashboard that feels like a recipe box on the kitchen table.

Kibako is self-hosted: you run your own copy, and your notes stay in a database you own. **[Run your own](docs/self-hosting.md)** in a few minutes on a free Vercel account:

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fkding60%2Fkibako&project-name=kibako&repository-name=kibako&root-directory=apps%2Fweb&build-command=pnpm%20run%20vercel-build&env=BETTER_AUTH_SECRET%2CCRON_SECRET&envDescription=Two%20random%20secrets%3A%20BETTER_AUTH_SECRET%20signs%20your%20sessions%2C%20CRON_SECRET%20guards%20the%20daily%20photo%20clean-up.%20Make%20each%20with%3A%20openssl%20rand%20-base64%2032&envLink=https%3A%2F%2Fgithub.com%2Fkding60%2Fkibako%2Fblob%2Fmain%2Fdocs%2Fself-hosting.md%23one-click-on-vercel&stores=%5B%7B%22type%22%3A%22integration%22%2C%22integrationSlug%22%3A%22neon%22%2C%22productSlug%22%3A%22neon%22%2C%22protocol%22%3A%22storage%22%7D%2C%7B%22type%22%3A%22blob%22%2C%22access%22%3A%22private%22%7D%5D)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/recipe-page-dark.png">
  <img alt="A recipe page in Kibako: a photo of pad thai beside its title, prep and cook times, nutrition per serving and a cooking mode button, with the ingredients and numbered method below." src="docs/screenshots/recipe-page.png">
</picture>

## What it does

### Your assistant saves things for you

Mention something in a chat and your assistant files it in the right place, with the right fields, instead of losing it in a chat history. Kibako checks every record against its schema and tells the assistant exactly what to fix, so what lands in your box is clean. Home shows what was filed recently, what is waiting for you, and what's coming up: a birthday, or something you said you'd do.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/home-dark.png">
  <img alt="Home: four changes waiting for review, recent activity from Claude and from you, and a &quot;Coming up&quot; column with things you said you would do and upcoming birthdays." src="docs/screenshots/home.png">
</picture>

### You stay in control

- **Changes the assistant shouldn't make on its own wait in Suggestions for your approval.** It can add freely, but anything that overwrites or removes information, and every deletion, waits for you. You decide per collection whether new records save right away or ask first.
- **Every change can be undone**, from the dashboard or by asking your assistant. Undoing is itself a change, so you can undo that too.
- **History shows who changed what**: you, Claude, or Claude with your approval, with the values before and after.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/inbox-review-dark.png">
  <img alt="Suggestions: a queue of four suggested changes on the left, and on the right Claude's suggested edit to where Aisha Bello lives, with the old value struck through, the new one below, and Approve, Edit &amp; approve and Reject buttons." src="docs/screenshots/inbox-review.png">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/history-undo-dark.png">
  <img alt="The history of Sarah Jenkins's record: an update by Claude that you approved, showing the new promise to introduce her to a friend, the date you last caught up and the conversations, with a &quot;Revert to before this&quot; button." src="docs/screenshots/history-undo.png">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/settings-capture-modes-dark.png">
  <img alt="Settings for each collection: people save right away, recipes ask first through Suggestions, and either can be switched off." src="docs/screenshots/settings-capture-modes.png">
</picture>

### The people you care about

Your assistant remembers the things you would hate to forget: Priya is training for an ultra and her daughter just started school, Grandad's birthday is on the 21st and you already got him the scarf, Sarah doesn't eat shellfish. Each person gets a page with what you last caught up about, how you met, their interests, dietary needs and gift ideas, and anything you said you would do for them, like lending a book.

Kibako doesn't keep score. It only knows what you have told your assistant, so it never says "you haven't spoken in 8 weeks" and never picks who you should message. The only reminders are promises you made yourself.

It keeps only what you share. Your assistant saves what you tell it (or what is already in your own mail and calendar, if you ask). It never looks people up on the web or social networks, and never stores sensitive things about them. Ask it to forget something and it does.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/person-page-dark.png">
  <img alt="Priya Raman's page: a promise to send her a training plan and to ask how her daughter is settling in at school, the day you ran the Bath half together, and a &quot;Things to remember&quot; panel with how you met, her interests and two gift ideas." src="docs/screenshots/person-page.png">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/people-dark.png">
  <img alt="People: friends with something you promised them at the top, then everyone else in an A to Z index." src="docs/screenshots/people.png">
</picture>

### Recipes you actually cook

- **Photos** of the dish on every card and recipe page, uploaded by you and credited when they come from somewhere else.
- **Cooking mode** sets the steps in large type, ticks them off as you tap, and keeps the screen awake.
- **Serving scaling** recalculates every quantity for 1, 2, 4 or 8 people.
- **Link previews**: save a recipe's source link and Kibako shows a short preview of the page. If the recipe has no photo yet, it uses the one the page offers.
- Your own tweaks sit beside the method like a note in the margin.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/recipes-grid-dark.png">
  <img alt="The recipes collection as a grid of cards, each with a photo, cuisine, time, calories, rating, tags and a short note such as &quot;Has your tweaks&quot;." src="docs/screenshots/recipes-grid.png">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/cooking-mode-dark.png">
  <img alt="Kimchi fried rice in cooking mode, scaled to serve 4: the first step ticked off, the current step lifted as a card, doubled ingredient quantities, and a preview of the source recipe on Maangchi's site." src="docs/screenshots/cooking-mode.png">
</picture>

### Edit anything yourself

Every record has a plain form, grouped into sections, with hints written for people. Saving adds a change to the history, so you can always go back.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/edit-form-dark.png">
  <img alt="The edit form for Priya Raman: a section index on the left, then fields for name, relationship, role, company and location with short hints, and a Save changes button at the bottom." src="docs/screenshots/edit-form.png">
</picture>

### Private by design

- **Your copy, your database.** You run Kibako yourself. The first account owns it and sign-up then closes, so nobody else can make an account on it.
- **Photos are private.** They are never at a public address, are stripped of location and camera data, and are shown only to you. Assistants can never add or change a photo.
- **Sign in your way.** A password, a passkey (fingerprint, face or device PIN), or GitHub.
- **Approving from a chat is off by default.** Some chat apps can show Approve and Reject buttons; you can allow that in Settings, knowing the server cannot tell your click from the assistant's.

### Works with your assistant

Kibako is a remote MCP server with OAuth sign-in, so it works with Claude, ChatGPT, Cursor, VS Code and other MCP clients. There are no API keys to copy: you sign in and approve access once. In chat apps that support MCP Apps, a record appears as a small card with a link back to the dashboard.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/settings-connect-dark.png">
  <img alt="Settings, &quot;Connect an assistant&quot;: the server URL with a Copy button, the one-line Claude Code command, and three steps for adding a custom connector in Claude.ai and Claude Desktop." src="docs/screenshots/settings-connect.png">
</picture>

### On your phone too

<table>
  <tr>
    <th>A recipe</th>
    <th>A person</th>
  </tr>
  <tr>
    <td>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/mobile-recipe-dark.png">
        <img alt="The pad thai recipe on a phone: the photo first, then the title, tags, times and nutrition." src="docs/screenshots/mobile-recipe.png">
      </picture>
    </td>
    <td>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/mobile-person-dark.png">
        <img alt="Priya Raman's page on a phone: a training plan you promised her, her birthday with two gift ideas, and the times you caught up." src="docs/screenshots/mobile-person.png">
      </picture>
    </td>
  </tr>
</table>

## Run it locally

You need Node 22 or later and pnpm 9. No Docker: the local database is PGlite.

```bash
pnpm install
pnpm db:dev                            # terminal 1: a local Postgres on port 5433
cp .env.example apps/web/.env.local    # then set BETTER_AUTH_SECRET (openssl rand -base64 32)
pnpm dev                               # terminal 2: http://localhost:3000
pnpm db:seed                           # optional: a demo account with sample people and recipes
```

Open `http://localhost:3000` to create your account, or sign in as `demo@example.com` / `demo-password-123` after seeding.

## Connect an assistant

For Claude Code:

```bash
claude mcp add --transport http kibako http://localhost:3000/api/mcp
```

Then run `/mcp`, choose Authenticate, sign in and approve. Claude.ai, Claude Desktop, other clients and troubleshooting are covered in [docs/mcp-setup.md](docs/mcp-setup.md). Settings in the dashboard always shows the exact URL and command for your installation.

## Run your own

[Self-hosting](docs/self-hosting.md) covers the three ways to run Kibako: one click on Vercel (Neon Postgres and a private Vercel Blob store come with it), your own server, or just your laptop. Photos can go to Vercel Blob, Cloudflare R2 or a local folder.

You can also offer a read-only public demo: visitors open `/demo` and look around a sample account, and nothing they do changes it. See [public demo](docs/public-demo.md).

## Learn more

- [Architecture](docs/architecture.md): how the pieces fit together, the write path, the MCP tools and the security model.
- [Self-hosting](docs/self-hosting.md): run your own, on Vercel, your own server or your laptop.
- [Deploying reference](docs/deploying.md): every variable, Cloudflare R2, and hosting for several people.
- [Public demo](docs/public-demo.md): let visitors look around a read-only sample account.
- [Development](docs/development.md): commands, tests, demo data and how to contribute.
- [Kibako in Obsidian](docs/obsidian.md): the same cards and pages, drawn from markdown notes in a vault, with assistant access, a public site and an export of your records.
- [Connecting an assistant](docs/mcp-setup.md): Claude Code, Claude.ai and other MCP clients.
- [DESIGN.md](DESIGN.md): the visual judgment calls (identity, colour meanings, cards, copy).
- Design history: the retired design specs and the original long DESIGN.md (read them with `git show 548e3cf:docs/specs/<file>` or `git show 548e3cf:DESIGN.md`; code comments citing "spec NN" refer to them).

## Status and credits

Kibako is a personal project under active development. License: not yet chosen.

The demo recipe photos come from Wikimedia Commons under public domain, CC0 and CC BY licences; see the [photo credits](packages/db/scripts/seed/photos/CREDITS.md). The link preview text in the demo data is illustrative, written for the demo rather than copied from the linked sites.
