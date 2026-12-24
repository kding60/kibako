# Kibako

Kibako (木箱, "wooden box") is a second brain in your Obsidian vault. Your recipes, the people you care about, articles and books are plain markdown notes, and Kibako draws them as cards and pages. Your AI assistant files new ones for you by writing the same notes.

There is no server to run and no account to make. The notes in your vault are the only copy.

## What it does

- **Cards and pages from markdown.** A note that says `kibako: recipe` opens as a recipe, with its photo, times, scalable ingredients and a cooking mode. The pencil shows the markdown.
- **A home page.** Suggestions waiting for you, promises and birthdays coming up, and what changed last.
- **Your own kinds of notes.** Each kind is one file in `_types/` that names its fields and sections. Recipes, people, articles, books and films, and memories come with it; edit them or write another. No code.
- **Room for ordinary notes.** Notes without a kind are listed under Other notes and open in the editor. "Turn into…" makes one a recipe, a person or anything else.
- **Assistants that write safely.** Claude Code works in the folder with a skill and a checker. Claude Desktop, claude.ai and ChatGPT connect through a small server. They add notes freely; anything that changes or deletes waits for your approval.
- **A public site if you want one.** Mark notes `publish: true` and Kibako writes plain files for any static host. People and memories can never be published.

People is a memory aid, not a contact manager. It only knows what you wrote down, and it never tells you how long it has been since you spoke to someone.

## Install

You need Node 22 or later, pnpm 9 and Obsidian 1.10.2 or later.

```bash
pnpm install
pnpm obsidian:install /path/to/vault
```

Then turn on Kibako in Settings → Community plugins. [The guide](docs/obsidian.md) covers notes, types, connecting an assistant, hosting the server and the public site.

## Work on it

`pnpm check` runs formatting, types and every test. [CLAUDE.md](CLAUDE.md) says how the code is laid out, and [DESIGN.md](DESIGN.md) holds the visual judgment calls.

Kibako began as a web app with its own database. That version is in the history: `git show da803a9:README.md`.

## Status

A personal project under active development. License: not yet chosen.
