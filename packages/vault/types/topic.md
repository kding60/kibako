# Topics

Everything to be able to talk through: system designs, and concepts such as deadlock or a TLS handshake. One note per question.

**When to save one:** the user wants to be able to answer it in an interview. A reusable solution is a pattern, and a coding problem is a problem.

**How to write it**

- `area` is what the collection is filtered by, so reuse one that is there: high-level design, low-level design, networking, operating systems, databases, object-oriented, python. High-level design is about services, storage and scale; low-level design is about classes and their methods.
- **In short** is the answer to give first, in one or two sentences. For a design it is the question.
- **Requirements** and **Core pieces** are for designs: what it must do and the limits agreed on, then the services or classes, each with its one job.
- **Details** is what comes next when asked for more: the explanation, the data flow or a mermaid diagram, or the code.
- **Deep dives** has one `###` per hard part, such as fan-out for a celebrity's posts.
- **Trade-offs** says what was chosen over what, and why. **Follow-ups** are the questions that usually come next.
- Leave out a section the user hasn't worked out.
- `important` is theirs: only tick it when they say so.
- `familiarity` is theirs: 1 (can't start) to 5 (know it cold). Only set it when they say so; leave it out when unrated.
- When they ask to see one again, add it under **Review** with a date: `- [ ] Do it again (due 2026-12-28)`.
- When they are practising, ask before showing anything but In short and Requirements.

```yaml
name: Topics
noun: topic
category: Study
folder: study/topics
icon: lightbulb

fields:
  area: { type: text, required: true }
  important: checkbox
  familiarity: { type: rating, practice: true }
  link: link

sections:
  In short: { type: text, also: [Question] }
  Requirements: list
  Core pieces: { type: list, also: [Components, Classes] }
  Details: { type: text, also: [Design, Code] }
  Deep dives: text
  Trade-offs: list
  Follow-ups: list
  Slips: { type: list, also: [Mistakes] }
  Review: { type: tasks, remind: true }
  Attempts: log

card:
  subtitle: area
  bookmark: important
  excerpt: In short

page:
  side: [Requirements, Slips, Review, link]
  side_top: true
  ask:
    - { label: Quiz me, say: "Ask me about this topic as an interviewer would, one question at a time." }
    - { label: Give me a hint, say: "Give me one small hint for how to start on this, without the answer." }

collection:
  style: index
  title: All topics
  filter: [important, area]
  sort: [area, familiarity]
  ask:
    - { label: Pick one and quiz me, say: "Pick one topic from this list for me to practise now, rather one I know less well, and quiz me on it." }
```
