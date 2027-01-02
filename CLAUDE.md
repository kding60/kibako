# Kibako

A second brain in an Obsidian vault: typed markdown notes, drawn as cards and pages for people, written by AI assistants through a skill or an MCP server. The notes are the only copy; there is no database or account.

`packages/vault` (types, notes, suggestions, every rule on assistant writes; `src/view`: what a view may say; starter types and the skill) · `packages/views` (React cards and pages, `css/views.css`) · `apps/obsidian` (plugin) · `apps/vault-server` (MCP, local and hosted) · `tooling/repo-checks` (architecture/convention checks).

`docs/obsidian.md` says how it all behaves for the person. The web app and its database were retired; they are at `git show faf8434:<path>`.

`pnpm check` (biome + typecheck + all tests, including the architecture and convention checks) must pass. `pnpm obsidian:install <vault>` builds and installs the plugin, skill and types.

## Judgment calls the checks can't make

- Rules about what may be written go in `packages/vault`; the plugin, servers and checker only call it. A new rule must hold for all of them.
- Add freely, never destroy: any new assistant path that overwrites or removes must become a suggestion in `_suggestions/`, unless the person lets that assistant change notes directly (`direct`, off by default; deletions always wait). Refuse what an assistant may not set (`always_know`) with a message, never strip it silently.
- Change a note by editing the lines that hold the value. Never rewrite a file from parsed data: comments, spacing and headings Kibako doesn't know belong to the person.
- A note that doesn't fit its type still opens; say which line to fix.
- Types are data. A new kind of note must need only a file in `_types/`, never a component or a branch on a type's name.
- Notes without a type, and everything in the vault that isn't a note, are invisible to assistants on a server. Only Kibako AI has the notes without a type, while the person's setting says so; folders they hide and the scratchpad stay out.
- Words for assistants (type prose, skill, tool descriptions) and words for people (labels, `about`, empty states) are separate. People is a memory aid, not a CRM: never claim how long since someone was contacted.
- Vaults can hold thousands of notes and the plugin runs on phones: no Node modules in `apps/obsidian` (only `src/ask/claude.ts`, which runs Claude Code for Kibako AI on a computer and asks for Node when a chat starts), parse on change rather than on draw, no work per keystroke over the whole vault.
- UI: read `DESIGN.md` before a new visual surface or a redesign. Reuse `PageHeader`, `EmptyState` and `buttonClass`; colours only from tokens.
- Scripts run as `node file.ts`: erasable TypeScript only, imports with their extension.
- Never test against a person's own vault; use one with made-up notes.
