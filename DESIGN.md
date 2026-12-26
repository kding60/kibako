# DESIGN.md — Kibako

Judgment calls only. Tokens live in `packages/views/css/views.css`; mechanical rules (tokens only, no gradients, spinners or tracked caps, views that name no type) are checks in `tooling/repo-checks`. The original is at `git show 548e3cf:DESIGN.md`.

## Identity

- A recipe box, not an admin console: warm paper and walnut ink, one bay-green accent. No cream-and-terracotta, pills, rounded display face, paper textures, stickers or emoji.
- Dark mode is the same desk by lamplight (warm umber, cream ink), an equal of light, not a second palette.
- Inside Obsidian it is a guest: the sidebar, editor, tables and pages share one look, "Use my theme's colours" gives all of it back, and nothing outside Kibako's own panes changes shape.

## Colour has one meaning each

- Amber (`pending`) means only "waiting on you". Green is the primary action or a good sign. A birthday is neutral.
- Colour never carries meaning alone: pair it with an icon or text. Emphasis comes from weight, not colour.

## Layout

- Lists are ruled, not boxed. Boxes are only for collection cards, waiting notices, the current step ("card pulled forward"), and the person's own notes. Never nest cards.
- One primary action per view. Others are outline or plain links. A segmented control's active item is an ink fill, never primary.
- The type says how a collection looks; **Display** is where the person changes it. A new choice must make sense for every type, and nothing in it changes a note. A compact row leaves out whole facts, never half of one; a reason may be cut short, but not its day.
- Panes are narrow and wide on the same screen: lay out by container width, never by window width.

## Cards

- A card answers "what is this" and "why now". Everything else goes on the page. An empty footer beats filler.
- A photo is a picture, never a strip: 3:2 (2:3 for covers and posters), and the same footprint with or without a photo. No gradient wash for effect.

## Copy

- The reader is the person. Words for assistants stay in type files, the skill and tool descriptions.
- People is a memory aid, not a CRM: never nag about time since contact or claim how long it's been.
- Sentence case. No eyebrow above a heading. Empty states name the next step in the box's own words, with no jokes and no "!". Errors say what happened, on which line, and what to do. An action keeps its name through a flow ("Approve" → "Approved").

## Interaction

- In a list, what can be done to a note (`data-on-hover`) shows with the pointer or focus, and what is set stays, as do stars to rate with. By touch, and on the note's own page, it always shows.
- Focus never falls to `<body>`: after any action, move it on purpose (the next item, or the pane's heading).
- Links behave like Obsidian's: a modifier or middle click opens another tab.
