# Kibako

Kibako (木箱, "wooden box") is a second brain that your AI assistant keeps for you. Tell Claude, ChatGPT or any other MCP client about a friend's new job or a recipe you loved, and it files a tidy, typed record: the people in your life, with follow-ups and contact details, and the recipes you cook, with more kinds of records to come. You browse, edit, approve and undo everything in a calm dashboard that feels like a recipe box on the kitchen table.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/recipe-page-dark.png">
  <img alt="A recipe page in Kibako: a photo of pad thai beside its title, prep and cook times, nutrition per serving and a cooking mode button, with the ingredients and numbered method below." src="docs/screenshots/recipe-page.png">
</picture>

## What it does

### Your assistant saves things for you

Mention something in a chat and your assistant files it in the right place, with the right fields, instead of losing it in a chat history. Kibako checks every record against its schema and tells the assistant exactly what to fix, so what lands in your box is clean. Home shows what was filed recently, what is waiting for you, and who is worth a message this week.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/home-dark.png">
  <img alt="Home: four changes waiting for review, recent activity from Claude and from you, and a &quot;Worth a look&quot; column with overdue follow-ups and upcoming birthdays." src="docs/screenshots/home.png">
</picture>

### You stay in control

- **Changes the assistant shouldn't make on its own wait in your Inbox.** It can add freely, but anything that overwrites or removes information, and every deletion, waits for you. You decide per collection whether new records save right away or ask first.
- **Every change can be undone**, from the dashboard or by asking your assistant. Undoing is itself a change, so you can undo that too.
- **History shows who changed what**: you, Claude, or Claude with your approval, with the values before and after.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/inbox-review-dark.png">
  <img alt="The Inbox: a queue of four suggested changes on the left, and on the right Claude's suggested edit to Marcus Lee's role, with the old value struck through, the new one below, and Approve, Edit &amp; approve and Reject buttons." src="docs/screenshots/inbox-review.png">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/history-undo-dark.png">
  <img alt="The history of Sarah Jenkins's record: an update by Claude that you approved, showing the changed follow-ups, contact date and touchpoints, with a &quot;Revert to before this&quot; button." src="docs/screenshots/history-undo.png">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/settings-capture-modes-dark.png">
  <img alt="Settings for each collection: people save right away, recipes ask first through the Inbox, and either can be switched off." src="docs/screenshots/settings-capture-modes.png">
</picture>

### The people in your life

Each person gets a page with what you said you would do for them, the conversations your assistant heard about, and the things worth remembering: how you met, their birthday and gift ideas, interests, dietary needs and contact details. The follow-ups you committed to drive the page, so it nudges you about promises, not about how long it has been. Kibako never claims "you haven't spoken in 8 weeks", because your assistant only hears about some of your conversations.

Contact details are handled politely. Assistants are told to save only what you give them (or what is in your own mail and calendar when you ask), never to search the web or social networks for someone, and never to store sensitive traits. When you ask it to forget something, it removes it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/person-page-dark.png">
  <img alt="Lukas Weber's page: an open follow-up due tomorrow and a finished one, a timeline of two touchpoints with a quiet gap between them, and a &quot;Things to remember&quot; panel with his email, LinkedIn, how you met and his interests." src="docs/screenshots/person-page.png">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/people-dark.png">
  <img alt="The Relationships collection: people with follow-ups as cards at the top, then everyone else in an A to Z index." src="docs/screenshots/people.png">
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
  <img alt="The edit form for Priya Raman: a section index on the left, then fields for name, relationship type, role, company and location with short hints, and a Save changes button at the bottom." src="docs/screenshots/edit-form.png">
</picture>

### Private by design

- **Your data is yours alone.** Every user's records are kept apart by the database itself (Postgres Row-Level Security), not only by the app's code. A mistake in a query still cannot show you someone else's records.
- **Photos are private.** They are stored in a private bucket, stripped of location and camera data, and shown only to you through short-lived links. Assistants can never add or change a photo.
- **Approving from a chat is off by default.** Some chat apps can show Approve and Reject buttons; you can allow that in Settings, knowing the server cannot tell your click from the assistant's.

### Works with your assistant

Kibako is a remote MCP server with OAuth sign-in, so it works with Claude Code, Claude.ai, Claude Desktop and other MCP clients. There are no API keys to copy: you sign in and approve access once. In chat apps that support MCP Apps, a record appears as a small card with a link back to the dashboard.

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
        <img alt="Priya Raman's page on a phone: an overdue follow-up, her birthday with two gift ideas, and her touchpoints." src="docs/screenshots/mobile-person.png">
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

Open `http://localhost:3000/sign-up` to create an account, or sign in as `demo@example.com` / `demo-password-123` after seeding.

## Connect an assistant

For Claude Code:

```bash
claude mcp add --transport http kibako http://localhost:3000/api/mcp
```

Then run `/mcp`, choose Authenticate, sign in and approve. Claude.ai, Claude Desktop, other clients and troubleshooting are covered in [docs/mcp-setup.md](docs/mcp-setup.md). Settings in the dashboard always shows the exact URL and command for your installation.

## Deploy it

Kibako runs on Vercel with a Neon Postgres database and a private Cloudflare R2 bucket for photos. The [deploy guide](docs/deploying.md) walks through all three, including the database roles, environment variables and the daily photo clean-up.

You can also offer a read-only public demo: visitors open `/demo` and look around a sample account without signing up, and nothing they do changes it. See [public demo](docs/public-demo.md).

## Learn more

- [Architecture](docs/architecture.md): how the pieces fit together, the write path, the MCP tools and the security model.
- [Deploying](docs/deploying.md): Vercel, Neon and Cloudflare R2, step by step.
- [Public demo](docs/public-demo.md): let visitors look around a read-only sample account.
- [Development](docs/development.md): commands, tests, demo data and how to contribute.
- [Connecting an assistant](docs/mcp-setup.md): Claude Code, Claude.ai and other MCP clients.
- [Specs](docs/specs/00-overview-and-adrs.md): the binding design documents, starting with the overview and decisions.
- [DESIGN.md](DESIGN.md): the visual system.

## Status and credits

Kibako is a personal project under active development. License: not yet chosen.

The demo recipe photos come from Wikimedia Commons under public domain, CC0 and CC BY licences; see the [photo credits](packages/db/scripts/seed/photos/CREDITS.md). The link preview text in the demo data is illustrative, written for the demo rather than copied from the linked sites.
