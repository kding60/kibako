# Shelf

What you thought of the books, films, shows, anime and games in your life, and the ones people told you to try. One note per title.

**When to save one:** you react to something you read, watched or played, or someone recommends something and you want to remember it.

**How to write it**

- This is not a catalogue. Never import a library, and never track pages, hours or episodes.
- **Thoughts** are your reaction, in your words. For something on the list: why you want to get to it, or what you were told about it. Never a plot summary.
- `rating` and `favorite` are yours: only when you give a number, or call it a favorite. "Loved it" is neither.
- `status` is what you said. Never guess that you finished something.
- `kind` is anime for animated series and films from Japan.
- `by` is the author, director, studio or creator; `year` is when it first came out. Leave them out when unsure.
- **Lines worth keeping** are word for word.
- `cover` is its upright cover or poster, when you have an image of it. Never one of another title.

```yaml
name: Shelf
noun: title
folder: shelf
icon: library

fields:
  kind: { type: choice, options: [book, film, show, anime, game], required: true }
  by: text
  year: text
  status: { type: choice, options: [on the list, started, finished, set aside] }
  rating: rating
  favorite: { type: checkbox, icon: heart }
  recommended_by: text
  with: { type: list, label: With }
  finished: date
  series: text
  link: link
  cover: image
  tags: list

sections:
  Thoughts: text
  Lines worth keeping: { type: list, style: quote, also: [Quotes] }
  Seasons: list
  Watched again: log

card:
  cover: { image: cover, tint: kind, label: kind, icon: books, tall: true }
  subtitle: [kind, by, year]
  excerpt: Thoughts
  show: [rating, status]
  bookmark: favorite

page:
  badges: [tags]
  stats: [rating]
  side: [status, recommended_by, with, finished, series, link]

collection:
  tabs: kind
  filter: [favorite, status]
  sort: [status, rating]
```
