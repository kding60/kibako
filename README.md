<img src="apps/obsidian/src/logo.svg" width="72" alt="">

# Kibako

Kibako (木箱, "wooden box") is a second brain in your Obsidian vault. Your recipes, the people you care about, the books you read and what you are studying are plain markdown notes, and Kibako draws them as cards and pages. Your AI assistant files new ones for you by writing the same notes.

The notes in your vault are the only copy. There is no database, no account, and nothing to host unless you want to reach your notes from claude.ai or ChatGPT.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.webp">
  <img src="docs/images/hero.webp" alt="People in an Obsidian vault, with things to do for them and favorites, between a sidebar of collections and a chat. In the chat Kibako AI says whose birthday is next, has logged a swim with a friend, and asks to tick off a promise with Approve and Reject buttons.">
</picture>

## Your notes stay markdown

A note that says `kibako: recipe` opens as a recipe, with its photo, times, scalable ingredients and a cooking mode. The pencil shows the markdown. Notes without a kind have lists of their own and open in the editor as always.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/markdown-dark.webp">
  <img src="docs/images/markdown.webp" alt="The same pad thai note twice: plain markdown on the left, and on the right a recipe page with its photo, times and ingredients.">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/recipe-dark.webp">
  <img src="docs/images/recipe.webp" alt="A risotto recipe in cooking mode, scaled to serve four, with two ingredients and the first step ticked off and the second step marked as next.">
</picture>

## A page for the people you care about

What you said you'd do, what you talked about, a birthday coming up, the book they would like. It is a memory aid, not a contact manager: it only knows what you wrote down, and it never tells you how long it has been since you spoke to someone.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/person-dark.webp">
  <img src="docs/images/person.webp" alt="A page for a friend, Hannah Moore, marked with a star: her birthday next week, things you said you would do, past conversations, her interests and gift ideas.">
</picture>

## A shelf for what you read, watch and play

Books, films, shows, anime and games stand under their covers, with what you are in the middle of apart from what you want to try next. One press shows only the games, or only your favorites.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/shelf-dark.webp">
  <img src="docs/images/shelf.webp" alt="A shelf of titles under their covers, in groups for those on the list and those started, with buttons above for book, film, show, anime and game.">
</picture>

## Practise what you are learning

Study keeps coding problems, the patterns behind them, and topics to be able to talk through. Rate how well you know each one, bookmark the important ones, filter by difficulty or category, or let it pick one at random. **Review** sets a day to do one again, which shows up on Home when it is near.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/study-dark.webp">
  <img src="docs/images/study.webp" alt="Eight coding problems with menus for familiarity, difficulty, category and lists, a button to pick one at random, two with a review date, and stars for how well each is known.">
</picture>

A problem links to its pattern, and keeps your solution, your slips and when you last tried it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/problem-dark.webp">
  <img src="docs/images/problem.webp" alt="The page of one coding problem: four of five stars for familiarity, a review due on 31 December, a slip to avoid, the key idea, and a sliding window solution in Python.">
</picture>

## Assistants write, you decide

Say "save this recipe" or "remember that Hannah got the library job", and your assistant writes the note.

- **Claude Desktop, claude.ai and ChatGPT** connect through a small server. They add notes freely, and anything that changes or deletes one waits at the top of your Inbox for you to approve. Claude Desktop's server runs on your computer; claude.ai and ChatGPT need one you host, which works on the vault's private GitHub repo.
- **Kibako AI** is the chat in the first picture, in Obsidian's right sidebar. It knows the note or collection you have open, and an @ adds others. It runs the Claude Code on your computer. So far it has only been tried on a Mac.
- **Claude Code** works in the vault's folder with a skill, which tells it to ask you before it changes or removes anything, and a checker for what it wrote.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/suggestions-dark.webp">
  <img src="docs/images/suggestions.webp" alt="Two changes suggested by ChatGPT and Claude, each with the text now, the suggested text, and Approve and Reject buttons.">
</picture>

## Your own kinds of notes

Recipes, people, articles, books and films, ideas, stocks, memories, and problems, patterns and topics to study come with it. Each kind is one file in `_types/` that names its fields and sections; edit them or write another. A `_types/tea.md` with this block is enough for a collection of teas, with cards, a page, a table and a place in the sidebar:

```yaml
name: Teas
noun: tea
folder: teas
icon: leaf

fields:
  origin: text
  steep: minutes
  rating: rating

sections:
  Tasting notes: list
```

[The guide](docs/obsidian.md) shows the rest: Home, the table, types, connecting an assistant and hosting the server.

## Install

You need Node 22 or later, pnpm 9 and Obsidian 1.10.2 or later.

```bash
pnpm install
pnpm obsidian:install /path/to/vault
```

Then turn on Kibako in Settings → Community plugins.

## Work on it

`pnpm check` runs formatting, types and every test. `pnpm preview recipe` takes pictures of a collection or a note without opening a window (it needs Google Chrome), to look at a change, and `pnpm pictures` retakes the pictures above; both use a made-up vault. [CLAUDE.md](CLAUDE.md) says how the code is laid out, and [DESIGN.md](DESIGN.md) holds the visual judgment calls.

Kibako began as a web app with its own database. That version is in the history: `git show faf8434:README.md`.

## Status

A personal project under active development. License: not yet chosen. The people, the notes and the chat in the pictures are made up; the food photos are from Wikimedia Commons, and the covers belong to their publishers and studios ([credits](docs/images/CREDITS.md)).
