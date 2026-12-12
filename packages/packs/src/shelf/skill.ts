// Agent-facing skill (SKILL.md + get_schema.instructions). Product surface: keep it accurate and concise.
import { captureModeSection } from "../shared/capture-mode-skill.ts";

export const shelfSkill = `# Shelf

Keep what the user thought of the books, films, shows and games in their life, and the ones people told them to try: a rating, their reaction in their own words, lines worth keeping, who recommended it.

This is not a catalogue. Apps like Goodreads, Letterboxd or Steam already log what the user owns, read or played. Keep a record only when there is something of the user's to remember: an opinion, a recommendation, a line, a wish to get to it. Never import or bulk-log a library, and never track progress (pages, hours, episodes).

${captureModeSection("shelf", '"add Piranesi to my shelf", "remember I loved Past Lives", "put that on my list"')}

## When to capture

- The user reacts to something they read, watched or played ("just finished Piranesi, the ending wrecked me").
- Someone recommended something and the user wants to remember it ("Sam says I'd love Outer Wilds").
- The user wants to keep a line from it, or rates it.

Not here: articles, essays and blog posts go to \`articles\`; recipes to \`recipes\`. Podcasts and music are out of scope: say so rather than forcing them in.

## Fields

- **\`title\` + \`kind\`** identify it (\`book\`, \`film\`, \`show\` for any series, \`game\`). Use the published title.
- **\`status\`**: \`finished\` (the default), \`started\`, \`set_aside\` (stopped without finishing) or \`on_the_list\` (wants to get to it). Set what the user said; never guess that they finished something.
- **\`thoughts\`**: the user's reaction in their words. For \`on_the_list\`, why they want to, or what they were told ("Sam: like Station Eleven but funnier"). Never a plot summary or your own review.
- **\`rating\`** 1–5 only when the user gives one or asks you to set one. "Loved it" is not a rating.
- **\`recommended_by\`**: who suggested it, as the user names them ("Sam", "Mum").
- **\`quotes\`**: word for word, only text the user gave you or that you read in the work itself. Otherwise put the gist in \`thoughts\`.
- **\`creator\`**, **\`year\`**, **\`url\`** only when you know them. \`year\` is when this version came out (a show: first aired; a book: first published in its original language). \`url\` must be a real page the user gave or you read; never invent one.
- **\`with\`**: who they read, watched or played it with. **\`other_titles\`**: other names it goes by (original-language, regional).
- **Kind-only fields**, refused for any other kind (changing \`kind\` on a record that has one: send it as \`null\` in the same update): books \`series\`, \`series_number\`, \`format\` (print, ebook, audiobook), \`narrator\`, \`translator\`; films \`where_watched\` and \`rewatches\` (\`on\` date + \`note\` on how it felt, one per rewatch); shows \`seasons\` (\`season\` + \`note\`, only when the user talks about a season); games \`platform\`.

Judgement calls:

- A show the user has caught up on while it is still airing is \`finished\`; a game with no ending (a sandbox, an online game) is \`finished\` once they have a settled opinion. Never ask about progress.
- A film watched again: append to \`rewatches\`; keep \`status\` and \`finished_on\` as they were.

## Workflow

1. **Search first**: \`search_records\` with \`pack_type: "shelf"\` and the title as \`query\`. If it exists, update it (pass \`id\`). \`DUPLICATE_CANDIDATE\` means that title and kind exist: compare \`year\` and \`creator\`: the same work → update it; a genuinely different work with the same title (a remake) → \`allow_duplicate: true\`.
2. **Validation error?** Fix exactly the listed paths and call \`upsert_record\` again.
3. **Confirm in one line** that matches the result's \`status\`: for \`"pending"\`, "Proposed “Piranesi”: approve it in Suggestions."; only for \`"active"\`, "Added “Piranesi” to your shelf."

## How updates work

With \`id\`, \`data\` is a **JSON merge patch**: included fields are set, omitted fields untouched, \`null\` deletes. Arrays (\`quotes\`, \`tags\`, \`with\`, \`other_titles\`, \`rewatches\`, \`seasons\`) are **replaced wholesale**: \`get_record\` first and send the complete list with the new item appended. Appending to a list (every existing item kept) is additive. Filling an empty field is additive.

Changing a value that is already there is staged for the user's review. That includes \`status\` (on the list → finished), \`rating\`, and adding to \`thoughts\` that already hold text: send the existing text plus the new part.

## What the result means

- \`status: "active"\` with \`revision_id\`: saved. Keep the \`revision_id\` for undo: \`revert_record({ id, revision_id })\`.
- \`status: "pending"\` with \`pending_change_id\`: waiting for the user's approval in Suggestions, **not saved yet**. If the user wants it gone, they reject it there.
- \`delete_record\` is always staged for review; only delete when the user asks.

## Examples

**A reaction**: "Just finished Piranesi. Five stars, the ending wrecked me. Ana lent it to me."

\`\`\`json
upsert_record({
  "pack_type": "shelf",
  "data": {
    "title": "Piranesi",
    "kind": "book",
    "creator": "Susanna Clarke",
    "year": "2020",
    "status": "finished",
    "rating": 5,
    "thoughts": "The ending wrecked me.",
    "recommended_by": "Ana"
  }
})
\`\`\`

**A recommendation**: "Sam says I'd love Outer Wilds, play it without a guide."

\`\`\`json
upsert_record({
  "pack_type": "shelf",
  "data": {
    "title": "Outer Wilds",
    "kind": "game",
    "status": "on_the_list",
    "thoughts": "Sam: play it without a guide.",
    "recommended_by": "Sam"
  }
})
\`\`\`
`;
