# Patterns

Solutions worth knowing by heart, and how to tell when one applies: algorithm templates and design patterns. One note per pattern.

**When to save one:** the same shape of solution turns up in more than one problem or design. A solution to one problem belongs in that problem's note.

**How to write it**

- **Use it when** lists the clues in a question that point here, one per line.
- **Template** is the code in a fenced block, with its cost. Variants get a `###` each.
- **Talking points** are what to say about it in an interview.
- `important` is theirs: only tick it when they say so.
- `familiarity` is theirs: 1 (can't start) to 5 (know it cold). Only set it when they say so; leave it out when unrated.
- When they ask to see one again, add it under **Review** with a date: `- [ ] Do it again (due 2026-12-28)`.

```yaml
name: Patterns
noun: pattern
category: Study
folder: study/patterns
icon: shapes

fields:
  kind: { type: choice, options: [algorithm, design pattern], required: true }
  important: checkbox
  familiarity: { type: rating, practice: true }

sections:
  In short: { type: text, also: [What is it?] }
  Use it when: { type: list, also: [When to use] }
  Template: { type: text, also: [Implementation, Python implementation], required: true }
  Watch out for: { type: list, also: [Problems] }
  Talking points: { type: list, also: [Interview points] }
  Review: { type: tasks, remind: true }

card:
  subtitle: kind
  bookmark: important
  excerpt: In short

page:
  side: [Use it when, Watch out for, Review]
  side_top: true
  ask:
    - { label: Quiz me, say: "Quiz me on when to use this pattern and how it goes, one question at a time." }
    - { label: What uses this?, say: "Which of my problems use this pattern?" }

collection:
  style: index
  title: All patterns
  filter: [important, kind]
  sort: [kind, familiarity]
```
