# DESIGN.md — Kibako dashboard

Judgment calls only. Tokens live in `apps/web/app/globals.css`; mechanical rules (tokens only, no gradients, spinners or tracked caps, `busy` buttons, shared page chrome, no client theme scripts) are checks in `tooling/repo-checks`. The full original is at `git show 548e3cf:DESIGN.md`.

## Identity

- A recipe box, not an admin console: warm paper and walnut ink, one bay-green accent. No cream-and-terracotta, pills, rounded display face, paper textures, stickers or emoji.
- Dark mode is the same desk by lamplight (warm umber, cream ink), an equal of light, not a second palette.

## Colour has one meaning each

- Amber (`pending`) means only "waiting on you". Green is the primary action or a good sign. Agent blue means only "an AI did this". A birthday is neutral.
- Colour never carries meaning alone: pair it with an icon or text. Emphasis comes from weight, not colour.

## Layout

- Lists are ruled, not boxed. Boxes are only for collection cards, waiting notices, the item under review or the current step ("card pulled forward"), and the person's own notes. Never nest cards.
- One primary action per view. Bulk actions are outline or ghost. A segmented control's active item is an ink fill, never primary.
- Quick add happens in a side sheet. Edit is its own page with every section under a heading. No tabs, wizards or accordions for everything.

## Cards

- A card answers "what is this" and "why now". Everything else goes on the detail page. An empty footer beats filler.
- A photo is a picture, never a strip: 3:2, and the same footprint with or without a photo. No gradient wash for effect.

## Copy

- The reader is the person, not the assistant: never print schema or pack descriptions as written; use `fieldHints`, `dashboardLead` and the pack's user-facing description.
- People is a memory aid, not a CRM: never nag about time since contact or claim how long it's been; neutral "Last noted…", humane labels.
- Sentence case. No eyebrow above a heading. Empty states name the next step in the box's own words, with no jokes and no "!". Errors say what happened and what to do. An action keeps its name through a flow ("Approve" → "Approved").

## Interaction

- Open a confirm dialog before starting a transition, never inside one (see `useConfirm`).
- Focus never falls to `<body>`: after any action, move it on purpose (the next item's heading, the first invalid field, or the "Add" button).
- Demo: write controls stay visible and go through `useDemo().guard()`; don't hide or disable them.
