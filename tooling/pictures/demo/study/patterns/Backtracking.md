---
kibako: pattern
kind: algorithm
important: true
familiarity: 2
---
## In short

Build an answer one choice at a time. When it is finished or stuck, undo the last choice and try the next.

## Use it when

- "All the ways to …": orders, subsets, boards
- The input is small, about 20 items or fewer
- A half-built answer can already be ruled out

## Template

O(n · n!) for all the orders of n items.

```py
def permutations(items):
    """Every order the items can go in."""
    found, path, used = [], [], set()

    def extend():
        if len(path) == len(items):
            found.append(path[:])
            return
        for i, item in enumerate(items):
            if i in used:
                continue
            used.add(i)  # choose
            path.append(item)
            extend()  # explore
            path.pop()  # undo
            used.remove(i)

    extend()
    return found
```

## Watch out for

- Save a copy of the path; the path itself keeps changing
- Undo everything you did, in the opposite order

## Talking points

- Draw the tree of choices: its depth and width give the cost
- Ruling out a branch early matters more than anything else

## Review

- [ ] Do subsets and permutations from memory (due 2026-12-28)
