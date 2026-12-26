# Problems

Coding problems you have worked on, with the solutions you want to be able to write from memory. One note per problem.

**When to save one:** you solved or studied a problem and want to keep it. Never import a list of problems you haven't touched.

**How to write it**

- **Problem** is a paraphrase in a few lines, with the constraints that matter. Never the site's full text.
- **Key idea** is the one or two sentences that would unlock it: what in the question points to the approach.
- **Approaches** has one `###` per approach, best first, named with its cost: `### Sliding window · O(n) time, O(n) space`. Then a link to its pattern, `[[Sliding Window (Longest)]]`, and the code in a fenced block. Keep the user's own code and comments as they are.
- **Slips** are mistakes the user actually made, one per line.
- **Attempts** gets a line only when the user says they did it: `- 2026-12-23: 18 min, needed a hint`.
- `familiarity` is theirs: 1 (can't start) to 5 (write it cold). Only set it when they say so; leave it out when unrated.
- When they ask to see a problem again, add it under **Review** with a date: `- [ ] Do it again (due 2026-12-28)`.
- When they are practising, ask before showing Key idea or Approaches.

```yaml
name: Problems
noun: problem
category: Study
folder: study/problems
icon: code

fields:
  number: number
  difficulty: { type: choice, options: [easy, medium, hard] }
  category:
    type: choice
    options: [arrays & hashing, two pointers, sliding window, stack, binary search, linked list, trees, tries, heap / priority queue, backtracking, graphs, advanced graphs, 1-d dynamic programming, 2-d dynamic programming, greedy, intervals, math & geometry, bit manipulation]
  familiarity: { type: rating, practice: true }
  lists: list
  link: link

sections:
  Problem: text
  Key idea: text
  Approaches: { type: text, also: [Solution, Solutions] }
  Slips: { type: list, also: [Mistakes] }
  Review: { type: tasks, remind: true }
  Attempts: log

card:
  subtitle: [number, difficulty, category]
  excerpt: Problem

page:
  badges: [lists]
  side: [Review, Slips, link]
  stats: []
  side_top: true
  ask:
    - { label: Quiz me, say: "Quiz me on this problem. Don't show the solution or hint at it before I have tried." }
    - { label: Give me a hint, say: "Give me one small hint for this problem, without the solution." }
    - { label: Check my solution, say: "Check my solution:", finish: true }

collection:
  style: index
  title: All problems
  filter: [difficulty, category, lists]
  sort: [number, difficulty, category, familiarity]
  ask:
    - { label: Pick one and quiz me, say: "Pick one problem from this list for me to practise now, rather one I know less well, and quiz me on it." }
```
