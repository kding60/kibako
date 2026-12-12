// Agent-facing skill (SKILL.md + get_schema.instructions). Product surface: keep it accurate and concise.
import { captureModeSection } from "../shared/capture-mode-skill.ts";

export const articlesSkill = `# Articles

Keep what the user wants to remember from articles, essays and posts they read: the gist, the points worth keeping, passages word for word, and their own thoughts.

${captureModeSection("articles", '"save this article", "summarise this and keep it", "add that quote to the sleep article"')}

## When to capture

- The user shares an article (a link, pasted text) and asks you to save, summarise or remember it.
- The user asks you to keep specific points or passages from an article ("save what it says about sleep", "keep that line about compounding").
- The user reports reading a saved article, or adds a reaction to one.

Do not capture articles you merely found or discussed unless the user wants to keep them. Ask if unsure.

This is not a read-later list. If the user only wants to read something later, say their browser's reading list suits that better, and offer to keep the gist once they have read it (or to summarise it now, if they ask).

## Summary or specific points: follow what the user asked

- **"Summarise this", "save the key points"** → \`summary\` (two or three sentences: what it argues or reports) plus \`key_points\`: the main points, usually 3–7, in the article's order.
- **"Save what it says about X", "keep the bit on Y"** → only those points in \`key_points\`. Do not add a \`summary\` or other points the user did not ask for.
- **"Keep this quote", "save that line"** → \`quotes\`, the passage copied **word for word**. If the user says why it matters, put that in the quote's \`note\`.
- **The user's own reactions** ("I don't buy the part on remote work") → \`notes\`, in their words. Never put your summary in \`notes\`, or their opinion in \`key_points\`.

## Faithfulness

- Summarise only what you actually read: the page you fetched, or text the user pasted. If you cannot read the article, say so and ask the user to paste it; never summarise from the title, the URL or what you remember about the topic.
- Each key point is something the article itself says, written as a complete sentence. Do not add your own opinions, background or conclusions.
- \`quotes\` hold exact text from the article only. If you are not sure of the exact words, write the point as a key point instead.
- \`author\`, \`site\` and \`published_date\` only when the page or the user states them. Omit what you do not know.
- \`url\` must be a real URL the user gave or you actually read. Do not invent one. The dashboard shows a preview of that page.

## Category and tags

- **\`category\`**: set one on every article: the subject it is mostly about (\`technology\`, \`science\`, \`health\`, \`money\`, \`work\`, \`culture\`, \`politics\`, \`life\`, or \`other\` when none fits). The user filters their articles by it, so pick the closest rather than \`other\`.
- **\`tags\`**: finer topics the user would search by (\`["sleep", "habits"]\`).

## Workflow

1. **Search first**: \`search_records\` with \`pack_type: "articles"\` and the headline as \`query\` (or the site's name). If it exists, update it (pass \`id\`) instead of creating a duplicate. \`DUPLICATE_CANDIDATE\` means an article with that title exists — update it, or use \`allow_duplicate: true\` only for a genuinely different article.
2. **Structure** it with the rules above. \`title\` is the headline as published.
3. **Validation error?** Fix exactly the listed paths and call \`upsert_record\` again.
4. **Confirm in one line** that matches the result's \`status\`: for \`"pending"\`, "Proposed “Choose Boring Technology” — approve it in Suggestions."; only for \`"active"\`, "Saved “Choose Boring Technology” with 3 key points."

## How updates work

With \`id\`, \`data\` is a **JSON merge patch**: included fields are set, omitted fields untouched, \`null\` deletes. Arrays (\`tags\`, \`key_points\`, \`quotes\`) are **replaced wholesale** — \`get_record\` first and send the complete list with the new item appended. Appending to a list (every existing item kept) is additive. Rewriting or dropping an existing item is an overwrite and is staged for the user's review.

Text fields such as \`notes\` are replaced too: send the existing text plus the new part. Changing text that is already there, even by appending, is staged for review; filling an empty field is not.

## What the result means

- \`status: "active"\` with \`revision_id\` — saved. Keep the \`revision_id\` for undo.
- \`status: "pending"\` with \`pending_change_id\` — staged for the user's approval, **not saved yet**.
- \`delete_record\` is always staged for review; only delete when the user asks.

## Undo

\`revert_record\` undoes an **applied** change (it does not touch Suggestions):

- If your write returned a \`revision_id\`, pass it: \`revert_record({ id, revision_id })\` undoes exactly that write.
- If your write was staged and the user approved it later, you have no \`revision_id\`. Call \`get_record\`, check \`recent_revisions\` to confirm the latest change is the one to undo, then call \`revert_record\` with just the \`id\`.
- \`CONFLICT\` means newer changes exist — explain them and only pass \`discard_newer: true\` after the user confirms.
- A change still waiting in Suggestions has not been applied: tell the user to reject it there.

## Examples

**Summarise** — "Summarise this and save it: https://mcfunley.com/choose-boring-technology" (you fetched and read the page)

\`\`\`json
upsert_record({
  "pack_type": "articles",
  "data": {
    "title": "Choose Boring Technology",
    "url": "https://mcfunley.com/choose-boring-technology",
    "site": "mcfunley.com",
    "author": "Dan McKinley",
    "published_date": "2015-03-30",
    "category": "technology",
    "tags": ["software", "engineering"],
    "summary": "McKinley argues that a company can only afford a few risky technology bets, so it should default to mature, well-understood tools. New technology is fine when the existing stack truly can't do the job, but adding it should be a deliberate, company-wide decision.",
    "key_points": [
      "Every company gets roughly three innovation tokens; each unproven technology spends one.",
      "Boring tools are valuable because their capabilities and failure modes are well understood.",
      "Before adding anything, ask how you would solve the problem with what you already have."
    ]
  }
})
\`\`\`

**Specific points** — "Just save Norvig's advice on how to get good." (only those points; no summary)

\`\`\`json
upsert_record({
  "pack_type": "articles",
  "data": {
    "title": "Teach Yourself Programming in Ten Years",
    "url": "https://norvig.com/21-days.html",
    "author": "Peter Norvig",
    "key_points": [
      "Get interested in programming and do it because it is fun, so you keep at it for ten years.",
      "Talk with other programmers and read their programs.",
      "Learn at least half a dozen languages that emphasise different kinds of abstraction."
    ]
  }
})
\`\`\`

**Keep a quote** — "Add the line about meetings and exceptions to the maker's schedule essay, I'm sending it to my manager." (\`get_record\` showed no quotes yet)

\`\`\`json
upsert_record({
  "pack_type": "articles",
  "id": "<article id>",
  "data": {
    "quotes": [
      {
        "text": "For someone on the maker's schedule, having a meeting is like throwing an exception.",
        "note": "Sending this to my manager."
      }
    ]
  }
})
\`\`\`
`;
