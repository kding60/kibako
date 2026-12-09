// Agent-facing skill (SKILL.md + get_schema.instructions). Product surface: keep it accurate and concise.
import { captureModeSection } from "../shared/capture-mode-skill.ts";

export const recipesSkill = `# Recipes

Keep the user's personal cookbook: recipes they cook or want to cook, in a clean, structured form they can scale and follow — plus their own tweaks and ratings.

${captureModeSection("recipes", '"save this recipe", "add a tweak to my pad thai"')}

The pack default is \`suggest\` (every write staged); the user's setting wins.

## When to capture

- The user shares a recipe (pasted text, a link they summarise, a dish they describe cooking) and wants to keep it.
- The user says they want to try a dish and gives or asks you to find a recipe for it.
- The user reports a change ("I used half the chilli", "great with tofu instead of chicken") or a rating for a recipe already saved.

Do not capture recipes you merely discussed or suggested unless the user wants to keep them. Ask if unsure.

## Workflow

1. **Search by title first**: \`search_records\` with \`pack_type: "recipes"\` and the dish name as \`query\`. If it exists, update it (pass \`id\`) instead of creating a duplicate. \`DUPLICATE_CANDIDATE\` means a recipe with that title exists — update it, or use \`allow_duplicate: true\` only for a genuinely different recipe the user wants kept separately (then give it a distinguishing title, e.g. "Pad Thai (vegan)").
2. **Structure the recipe** using the rules below.
3. **Validation error?** Fix exactly the listed paths and call \`upsert_record\` again.
4. **Confirm in one line** that matches the result's \`status\`: for \`"pending"\`, "Proposed Pad Thai — approve it in your Pending Inbox."; only for \`"active"\`, "Saved Pad Thai."

## Structuring rules

- **Ingredients**: one object per ingredient, in order of use.
  - \`quantity\` is a number: "1 1/2" → \`1.5\`, "½" → \`0.5\`. Ranges → the lower bound, with the range in \`note\` ("2–3" → \`2\`, note "2–3").
  - \`unit\` is normalized and lowercase: \`g\`, \`kg\`, \`ml\`, \`l\`, \`tsp\`, \`tbsp\`, \`cup\`, \`oz\`, \`lb\`, \`clove\`, \`piece\`, \`pinch\`. Keep the source's measuring system; do not convert cups to grams. Omit \`unit\` for countable items ("2 eggs" → quantity 2, no unit).
  - "Salt to taste" → \`{ "item": "salt", "note": "to taste" }\` with no quantity.
  - Preparation ("finely chopped") goes in \`note\`, not in \`item\`.
- **Instructions**: one action per entry, in order, without "1." prefixes or headings. Split long paragraphs into steps.
- **Times** are whole minutes. **Servings** is a whole number.
- **Macros** are per serving and only when the user or source states them. Never estimate nutrition.
- **personal_tweaks** holds the user's own modifications and lessons, as short markdown bullets. Never rewrite \`instructions\` or \`ingredients\` to reflect a tweak unless the user asks you to change the recipe itself.
- **rating** (1–5) and **bookmarked** only reflect what the user said.
- \`source_url\` must be a real URL the user gave or you actually used. Do not invent one. The dashboard shows a preview of that page.
- **photo** is managed by the dashboard: the user uploads it on the recipe's page (assistants cannot upload images). Never set, invent, change or remove it, and never send \`"photo": null\`: a write that changes it is rejected. Leave it out of every write: an update that omits it keeps the photo. If the user asks for a photo, tell them they can add one when editing the recipe in the dashboard. When a recipe has a \`source_url\` and no photo, the server may add the source page's own photo by itself after the save (credited "Photo from <site>"); that is expected, not your doing, and you still never send \`photo\`.

## How updates work

With \`id\`, \`data\` is a **JSON merge patch**: included fields are set, omitted fields untouched, \`null\` deletes. Arrays (\`tags\`, \`ingredients\`, \`instructions\`) are **replaced wholesale** — send the complete list. Text fields such as \`personal_tweaks\` are replaced too: \`get_record\` first and send the existing text plus the new bullet.

## What the result means

- \`status: "pending"\` with \`pending_change_id\` — staged for the user's approval, **not saved yet** (the default for this pack).
- \`status: "active"\` with \`revision_id\` — saved directly (the user's capture mode allowed it). Keep the \`revision_id\` for undo.
- \`delete_record\` is always staged for review; only delete when the user asks.

## Undo

\`revert_record\` undoes an **applied** change (it does not touch the Pending Inbox):

- If your write returned a \`revision_id\`, pass it: \`revert_record({ id, revision_id })\` undoes exactly that write.
- If your write was staged and the user approved it later, you have no \`revision_id\`. Call \`get_record\`, check \`recent_revisions\` to confirm the latest change is the one to undo, then call \`revert_record\` with just the \`id\` (it reverts the latest applied change).
- \`CONFLICT\` means newer changes exist — explain them and only pass \`discard_newer: true\` after the user confirms.
- A change still waiting in the Pending Inbox has not been applied: tell the user to reject it there.

## Examples

**Create** — "Save my weeknight pad thai: 200 g rice noodles, 2 eggs, 2 tbsp fish sauce, 1 tbsp tamarind paste, lime to serve. Soak noodles, scramble eggs, toss everything in the wok. Serves 2, 15 min prep, 10 min cooking."

\`\`\`json
upsert_record({
  "pack_type": "recipes",
  "data": {
    "title": "Weeknight Pad Thai",
    "cuisine": "thai",
    "tags": ["weeknight", "noodles"],
    "servings": 2,
    "prep_time_minutes": 15,
    "cook_time_minutes": 10,
    "ingredients": [
      { "item": "rice noodles", "quantity": 200, "unit": "g" },
      { "item": "eggs", "quantity": 2 },
      { "item": "fish sauce", "quantity": 2, "unit": "tbsp" },
      { "item": "tamarind paste", "quantity": 1, "unit": "tbsp" },
      { "item": "lime", "note": "to serve" }
    ],
    "instructions": [
      "Soak the rice noodles in warm water until pliable, then drain.",
      "Scramble the eggs in a hot wok.",
      "Add the noodles, fish sauce and tamarind paste and toss until coated.",
      "Serve with lime wedges."
    ]
  }
})
\`\`\`

**Record a tweak** — "Made the pad thai again, way better with a teaspoon of sugar. 4 stars." (\`get_record\` showed no tweaks yet)

\`\`\`json
upsert_record({
  "pack_type": "recipes",
  "id": "<recipe id>",
  "data": { "personal_tweaks": "- Add 1 tsp sugar with the fish sauce.", "rating": 4 }
})
\`\`\`

**Undo** — "Actually, undo that last change to the pad thai." (it was approved from the inbox; \`get_record\` shows the latest revision is that update)

\`\`\`json
revert_record({ "id": "<recipe id>" })
\`\`\`
`;
