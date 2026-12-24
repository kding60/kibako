---
kibako: pattern
kind: algorithm
important: true
---
## In short

Put things in an order where everything comes after what it needs. Keep taking whatever needs nothing more.

## Use it when

- "Must come before", prerequisites, build steps
- Finding out whether things depend on each other in a circle

## Template

O(V + E) time and space.

```py
from collections import deque

def in_order(needed_by):
    """An order that respects every need, or None if there is a circle."""
    waiting = {node: 0 for node in needed_by}
    for nodes in needed_by.values():
        for node in nodes:
            waiting[node] += 1
    ready = deque(node for node, count in waiting.items() if count == 0)
    order = []
    while ready:
        node = ready.popleft()
        order.append(node)
        for other in needed_by[node]:
            waiting[other] -= 1
            if waiting[other] == 0:
                ready.append(other)
    return order if len(order) == len(waiting) else None
```

## Watch out for

- An order shorter than the list means there is a circle
- There is often more than one right order

## Talking points

- Each round of `ready` could be done at the same time
