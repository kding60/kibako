---
name: pictures
description: Retake or add the screenshots in README.md and docs/obsidian.md. Use when the look of Kibako, a starter type or the made-up notes changed, or a page needs a new picture.
---
`pnpm pictures` retakes all of `docs/images`, light and dark, in under a minute. `pnpm pictures hero home` takes only those. It opens an Obsidian of its own for that time; say so first, and never point it at a real vault.

- What each picture shows is a list in `tooling/pictures/src/shoot.ts`. A new one is an entry there.
- The notes are in `tooling/pictures/Notebook`. Everything in them is made up, except titles of real books, films and problems. Write problems and code in your own words: the repo is public. Run the code in a study note before you keep it.
- The pictures are always taken on the day in `src/vault.ts`; date notes around it. A recent note also goes in `RECENT` there.
- One run at a time: each one rebuilds the plugin.

Then look at every new picture yourself, light and dark: the right page, nothing cut in half, no stray hover or notice. Fix what looks wrong in Kibako, not in the picture. Update the alt text where the content changed, and `docs/images/CREDITS.md` if a photo was added or moved.
