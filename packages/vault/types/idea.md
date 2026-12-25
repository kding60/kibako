# Ideas

Things you might make or do one day: an app, a game, a trip, something for the house. What it is, why it is worth doing, and where it stands. One note per idea.

**When to save one:** the user describes something they would like to make or try, or asks to keep an idea. A chore or a single task is not an idea.

**How to write it**

- Name it as the user does, or with a few plain words. The file's name is the title.
- **In short** is one or two sentences: what it is, and who it is for if they said. It shows on the card.
- Write down their idea, not a better one. Never add features, prices, a market or a verdict they didn't give; ask, or offer it in your answer.
- **Already out there** is what does something like it, each with a link when you looked it up and what sets this idea apart, if they said.
- `status` is what they said, and left out when they didn't: `exploring` is for one they are working out, `someday` for one that can wait, `set aside` for one they decided against. Put why under **Verdict**, in their words, so it isn't thought through twice. Never guess that they started.
- `effort` and `favorite` are theirs: only when they say how much work it is, or that it is one they love.
- **Next** is the first small thing to do, with a date only if they gave one: `- [ ] Ask two neighbours (due 2027-01-09)`. It stays on the card until it is ticked, so when an idea is done or set aside, ask what to do with what is left.
- Anything longer, such as a plan, a table or a sketch of the parts, goes under a heading of its own at the end.
- When an idea comes up again, add to its note instead of making another.

```yaml
name: Ideas
noun: idea
folder: ideas
icon: sprout

fields:
  status: { type: choice, options: [started, exploring, someday, done, set aside] }
  effort: { type: choice, options: [an evening, a weekend, a few weeks, months] }
  favorite: { type: checkbox, icon: star }
  link: link
  tags: list

sections:
  In short: { type: text, also: [Summary, The idea] }
  Verdict: text
  Why: text
  How it works: { type: text, also: [The solution, Solution] }
  Already out there: { type: text, also: [Competitors, Alternatives] }
  Open questions: list
  Next: { type: tasks, remind: true, also: [Next steps] }

card:
  subtitle: [status, effort]
  excerpt: In short
  show: [tags]
  bookmark: favorite

page:
  badges: [tags]
  side: [Next, Open questions, link]

collection:
  filter: [favorite, effort]
  sort: [status, effort]
```
