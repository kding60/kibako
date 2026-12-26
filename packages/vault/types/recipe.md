# Recipes

Dishes you cook or want to try. One note per dish.

**When to save one:** you share a recipe and want to keep it, or ask for one to try. Not for dishes that only came up in conversation.

**How to write it**

- One ingredient per line, in the order they are used: `- 200 g rice noodles (soaked)`. Keep the source's units. Leave the amount out for "to taste".
- One action per step.
- Your own changes go under **My tweaks**. Never fold them into the ingredients or method unless you ask for that.
- Nutrition is per serving, and only when you or the source gave it. Never estimated.
- `rating` and `bookmarked` are yours: only set them when you say so.
- **Cooked** has a line for each time you made it, with anything worth knowing next time: `- 2026-12-20: less tamarind, better`. The date alone is enough. Only when you say you made it.
- **Planned** has the day you mean to make it: `- [ ] Cook it (due 2026-12-28)`.

```yaml
name: Recipes
noun: recipe
folder: cooking
icon: chef-hat

fields:
  cuisine: text
  tags: list
  servings: { type: number, label: Serves }
  prep_time: { type: minutes, label: Prep }
  cook_time: { type: minutes, label: Cook }
  calories: { type: number, unit: kcal, icon: flame }
  protein: { type: number, unit: g }
  carbs: { type: number, unit: g }
  fat: { type: number, unit: g }
  rating: rating
  bookmarked: checkbox
  source: link
  photo: image

sections:
  Ingredients: { type: checklist, scalable: true, servings: servings, required: true }
  Method: { type: steps, also: [Instructions, Directions, Steps], required: true }
  My tweaks: { type: text, style: note, also: [Notes] }
  Planned: { type: tasks, remind: true, plan: Cook it }
  Cooked: { type: log, count: true }

card:
  cover: { image: photo, tint: cuisine, label: cuisine, icon: dish }
  show:
    - { sum: [prep_time, cook_time], label: Total time }
    - calories
    - rating
    - tags
  bookmark: bookmarked

page:
  badges: [tags]
  stats: [prep_time, cook_time, servings, calories, protein]
  side: [Ingredients, rating, carbs, fat, source]
  side_first: true
  mode: Cooking mode
  ask:
    - { label: Swap something, say: "What can I use here instead of", finish: true }

collection:
  ask:
    - { label: What can I cook?, say: "What could I cook from this list with", finish: true }
```
