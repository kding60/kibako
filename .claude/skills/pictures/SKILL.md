---
name: pictures
description: Look at a change to Kibako in headless screenshots and have independent subagents review it, or retake the pictures in README.md and docs/obsidian.md. Use before calling any change to this repo done, and when the look of Kibako, a starter type or the made-up notes changed.
---
## Before a change is done

1. Run `pnpm check`.
2. If it can change what is drawn, run `pnpm preview <type or note path> …`, such as `pnpm preview recipe "cooking/Beef Pho.md" journal`. It opens no window and prints the pictures: wide and narrow, light and dark. Look at each. Views are shared, so take a type you did not mean to change too. It needs Google Chrome and draws collections, notes, `journal`, `inbox:2` (two suggestions waiting), `sidebar`, `home`, `category:Study` and `other`; what Obsidian draws itself needs `pnpm pictures`.
3. Have independent subagents review the whole diff, new files included: one for whether it is right (`CLAUDE.md`), and one for how it looks (`DESIGN.md`) when it is drawn. Give them what was asked for and where the diff and pictures are, not your opinion of them. They report and change nothing.
4. Check each finding yourself, fix what is real, take the pictures again and tell the user what you left and why.

## The pictures in the docs

A new type or new made-up notes change Home and the sidebar, so retake those too. `pnpm pictures` retakes all of `docs/images`, light and dark, in under a minute. `pnpm pictures hero home` takes only those. It opens an Obsidian of its own for that time; say so first, and never point it at a real vault.

- What each picture shows is a list in `tooling/pictures/src/shoot.ts`. A new one is an entry there.
- The notes are in `tooling/pictures/demo`. Everything in them is made up, except the titles and makers of real books, films, shows, anime, games and problems, and their covers, kept small. Write problems and code in your own words: the repo is public. Run the code in a study note before you keep it.
- The pictures are always taken on the day in `src/vault.ts`; date notes around it. A recent note also goes in `RECENT` there.
- One run at a time: each one rebuilds the plugin.

Then look at every new picture yourself, light and dark: the right page, nothing cut in half, no stray hover or notice. Fix what looks wrong in Kibako, not in the picture. Update the alt text where the content changed, and `docs/images/CREDITS.md` if a photo was added or moved.
