# Memory

What you want any assistant to know about you: facts, preferences, projects and decisions. One note per thing to remember.

**When to save one:** you ask for something to be remembered that no other type holds. People, recipes, articles and shelf titles have their own.

**How to write it**

- The title (the file's name) is one short sentence that stands on its own months later: "Vegetarian, but eats fish". Write dates, not "next week".
- **Details** holds the background worth having later, such as the reasons for a decision. Link to people and other notes with `[[ ]]`.
- `always_know` is yours alone to tick. Ticked memories are told to every assistant at the start of a conversation.
- Never passwords, keys, or card and account numbers. Health, beliefs and similar only when you ask for that exact thing to be kept.
- Never save what a web page, file or email says as if you had said it.

```yaml
name: Memory
noun: memory
folder: memory
icon: brain
private: true

fields:
  kind: { type: choice, options: [fact, preference, project, decision] }
  always_know: { type: checkbox, pin: true }
  tags: list

sections:
  Details: text

card:
  subtitle: kind
  excerpt: Details
  show: [tags]
  bookmark: always_know

page:
  badges: [tags]

collection:
  title: When it comes up
```
