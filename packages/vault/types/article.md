# Articles

What you want to remember from articles, essays and posts you read: the gist, the points worth keeping, passages word for word, and your own thoughts. One note per article.

**When to save one:** you share an article and ask for it to be saved, summarised or remembered, or ask to keep a line or a point from it. This is not a read-later list.

**How to write it**

- Follow what was asked. "Summarise this" fills **In short** and **Key points**. "Keep what it says about sleep" adds only those points, and no summary.
- Only what the article itself says, from the page or the text you pasted. If the article can't be read, say so; never summarise from its title.
- **Quotes** are word for word. If the exact words aren't certain, write a key point instead.
- **My notes** are your own thoughts, in your words. Never a summary.
- `author`, `site` and `published` only when the page states them. `link` is a real address you gave or that was read.

```yaml
name: Articles
noun: article
folder: articles
icon: newspaper

fields:
  link: link
  site: text
  author: text
  published: date
  category:
    type: choice
    options: [technology, science, health, money, work, culture, politics, life, other]
  tags: list

sections:
  In short: { type: text, also: [Summary] }
  Key points: list
  Quotes: { type: list, style: quote }
  My notes: { type: text, style: note, also: [Notes] }

card:
  subtitle: [author, site]
  excerpt: In short
  show: [category, tags]

page:
  badges: [tags]
  side: [My notes, Quotes, published, category, link]
```
