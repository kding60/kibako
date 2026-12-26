# People

The people you care about: what matters to them, times you caught up, and what you said you would do for them. One note per person.

**When to save something:** you mention something about someone that you would hate to forget, or something you promised them.

**How to write it**

- Only what you said, or what is in your own mail or calendar when you ask for that. Never look people up online.
- Leave out sensitive things (health beyond what they can't eat, money, politics, faith) unless you ask for them to be kept.
- This is a memory aid, not a contact manager. Never remark on how long it has been since you spoke to someone.
- Something you said you would do goes under **Things I said I'd do**, with a date only if you gave one.
- `favorite` is yours, for the people you talk to most: only tick it when you say so.
- `birthday` is `1990-04-12`, or `--04-12` when the year is unknown.

```yaml
name: People
noun: person
folder: people
icon: users

fields:
  relationship:
    type: choice
    options: [friend, family, partner, colleague, mentor, acquaintance, other]
    icon: user
  role: text
  company: text
  location: { type: text, label: Lives in, icon: map-pin }
  met: { type: text, label: How you met }
  birthday: { type: date, yearly: true }
  interests: list
  dietary: { type: list, label: Dietary needs }
  email: list
  phone: text
  favorite: { type: checkbox, label: Favorites, icon: star }

sections:
  Things I said I'd do: { type: tasks, remind: true, also: [Promises, Follow-ups] }
  Conversations: log
  Gift ideas: tasks
  Notes: { type: text, style: note }

card:
  avatar: true
  bookmark: favorite
  subtitle: [role, company]
  show: [relationship, location]

page:
  badges: [relationship]
  side_title: Things to remember
  side: [met, birthday, location, interests, dietary, Gift ideas, Notes, email, phone]
  ask:
    - { label: Log a conversation, say: "We talked today:", finish: true }

collection:
  style: index
  title: Everyone
  first: favorite
```
