# Kibako in Obsidian

A plugin that draws typed markdown notes as Kibako cards and pages. The notes are the only copy of the data: there is no database or account, and git (or Obsidian Sync) covers history and undo.

- [Install](#install-into-a-vault), [Home and the sidebar](#home-and-the-sidebar), [notes](#notes), [types](#types)
- [Assistants](#assistants): in the vault, on this computer, or on your phone
- [Suggestions](#suggestions): approving what an assistant wants to change
- [A public site](#a-public-site) from the notes you choose
- [Moving from the Kibako web app](#moving-from-the-kibako-web-app)

## Install into a vault

```bash
pnpm install
pnpm obsidian:install /path/to/vault
```

This builds and copies three things, and prints each one:

| Where | What |
| --- | --- |
| `.obsidian/plugins/kibako` | The plugin |
| `.claude/skills/kibako` | Instructions for AI assistants, the checker, and a server for desktop apps |
| `_types/` | Starter types (recipe, person, article, shelf, memory). A type that is already there is never overwritten |

Then turn on Kibako in Settings → Community plugins. Run the same command again to update. Needs Obsidian 1.10.2 or later.

## Home and the sidebar

**Home** shows suggestions waiting for you, promises and birthdays coming up, and the notes that changed last. Open it from the box icon in the ribbon. It opens by itself when no other tab is open, or every time with "Start at Home" in Kibako's settings.

The left sidebar has a **Kibako | Folders** switch at the top. Kibako lists Home, Suggestions and every type with its count; the plus beside a type starts a new note. Folders is Obsidian's own file list. "Kibako: Switch sidebar between Kibako and folders" does the same from the command palette, and can have a hotkey.

Home and the sidebar are built from your types, so a new file in `_types/` appears there by itself. The line under a collection's title is the first sentence of its type file.

The left sidebar keeps one colour in both, and notes in the editor have the same paper, ink and type as the pages. "Use my theme's colours" in Kibako's settings turns all of it off and keeps your Obsidian theme.

### Other notes

Ordinary notes, the ones without a `kibako` property, have their own heading in the sidebar, **Other notes**, with your folders and loose notes under it. The heading opens a page of all of them, by folder, with their first line and when they changed; a folder opens a page of its own. A note opens in the editor as always, and they appear in Home's "Recently changed". Your templates folder is left out, and so is any folder you name under "Folders to hide" in Kibako's settings.

**Turn into…** makes one a recipe, a person or any other type. It is on the note's row, in the note's menu and in the command palette. It adds the `kibako` property and changes nothing else, and the note stays in its folder. If its headings don't fit the type, the note's page says which lines to fix. To undo it, delete the property.

Listing a note here shows it to nobody else: assistants connected through a Kibako server see only notes that have a type. Once you turn a note into one, they can see it.

## Notes

A note belongs to a type through its `kibako` property. Short values are properties; lists are `##` sections:

```markdown
---
kibako: recipe
cuisine: thai
servings: 2
---
## Ingredients
- 200 g rice noodles (soaked)

## Method
1. Soak the noodles.
```

Kibako notes open as pages; the pencil switches to markdown. Ticking a task or a bookmark changes that one line of the file. Everything else is edited as markdown. Ticking ingredients and cooking steps is only for the moment and is not saved.

## Types

Each `_types/<id>.md` holds one yaml block naming the fields and sections, plus prose about how to write that kind of note. They are `.md` rather than `.yaml` because Obsidian does not show yaml files. [The skill](../packages/vault/skill/SKILL.md) lists everything a type can say, and the starter types show it in use. For what it can't say, `advanced:` changes the finished card or page directly; its words are in `packages/domain/src/views/schema.ts`.

## Assistants

**Working in the vault folder** (Claude Code and similar): nothing to set up. The installed skill tells the assistant how to write notes and to run the checker:

```bash
node .claude/skills/kibako/check.mjs
```

It lists every line it could not read, dates that don't exist and photos that aren't there, and exits with an error if there are any. The same problems appear at the top of the note's page.

**Desktop apps** (Claude Desktop and similar) start a small server on your computer. Add this to the app's MCP settings, with your vault's path in both places:

```json
{
  "mcpServers": {
    "kibako": {
      "command": "node",
      "args": ["/path/to/vault/.claude/skills/kibako/mcp.mjs", "/path/to/vault"]
    }
  }
}
```

**Phone and web apps** (claude.ai, ChatGPT) need a server they can reach. It reads and writes the vault's private GitHub repo; see [Hosting the server](#hosting-the-server).

Through either server an assistant sees only notes that have a type and are saved as UTF-8. It is told your ticked `always_know` memories at the start of each conversation. New notes and additions are saved at once. Changes and deletions wait for you. It can never set `publish` or `always_know`.

## Suggestions

A change or deletion that waits is a file in `_suggestions/`. Obsidian's status bar shows how many there are; click it, or run "Kibako: Review suggestions", to approve or reject each one. If the note has changed since, the suggestion can't be approved, so newer words are never overwritten or deleted.

## Hosting the server

1. On GitHub, make a fine-grained token for the vault's repo alone, with **Contents: read and write**.
2. Build it with `pnpm --filter @app/vault-server build`. This makes `apps/vault-server/dist/server.mjs`, one file that runs on any Node 22 host, and a prebuilt Vercel deployment (`cd apps/vault-server && vercel deploy --prebuilt --prod`).
3. Set these on the host:

| Variable | What |
| --- | --- |
| `KIBAKO_URL` | The server's public address, such as `https://notes.example.com` |
| `KIBAKO_KEY` | What you type to connect an assistant: 32 characters or more, from `openssl rand -base64 32` |
| `VAULT_REPO` | `owner/name` |
| `GITHUB_TOKEN` | The token from step 1 |
| `VAULT_BRANCH` | Optional; the repo's default branch otherwise |
| `KIBAKO_REDIRECT_HOSTS` | Optional, comma separated: apps other than Claude and ChatGPT that may connect |

4. In the assistant, add a custom connector with the address `<KIBAKO_URL>/mcp`, and type the key when it asks.

Each write is one commit. Obsidian has to pull to show it and push for the assistant to see your edits; the Obsidian Git plugin can do both on a timer. Changing `KIBAKO_KEY` disconnects every assistant.

## A public site

Add `publish: true` to a note, then:

```bash
pnpm vault:site /path/to/vault --out ./site --serve
```

This writes plain files you can put on any static host, and shows them on this computer first. Use `--base /kitchen/` if the site will live under a path.

- Only typed notes that say `publish: true` are included. A type with `private: true` (People and Memory) never is, whatever its notes say.
- Comments (`%% … %%`) are left out. A link to a note that isn't published keeps its words and loses the link.
- Only the photo on a note's card is copied. It is re-encoded, which removes where and when it was taken. If two photos have the same name, write the folder too.
- `_site.md` holds the site's `title` and `description` as properties, and the words for its first page.

The site changes only when you run the command again and upload the result.

## Moving from the Kibako web app

The web app and its export are no longer in this branch. Run the export from the last commit that has them, in a folder of its own:

```bash
git worktree add ../kibako-web da803a9
cd ../kibako-web && pnpm install
set -a; . /path/to/the/.env.local; set +a    # the database and photo settings of the copy to export
pnpm vault:export /path/to/vault --email you@example.com
```

It writes each active record as a note, with its photo in `attachments/`. It only reads the database, and never overwrites a file, so it is safe to run again. Try an empty folder first.

Links between records become a **Related** section, and anything the starter type has no field for goes under **Also saved**. Left out: archived records, changes still waiting for review (it says how many of each), revision history, book and film covers, dashboard layout, and the date each promise was made.

## Code

- `packages/vault` turns text into records and holds every rule about what an assistant may write. It has no file or Obsidian access (its `cli/` reads the disk).
- `packages/views` draws records as cards and pages, for the plugin and the site alike. `packages/domain` says what a view may contain.
- `apps/obsidian` is the plugin, `apps/vault-server` the two assistant servers, `apps/vault-site` the site.
