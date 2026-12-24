---
kibako: pattern
kind: algorithm
important: true
familiarity: 4
---
## In short

Visit everything one step away, then everything two steps away. The first time you reach a place is the shortest way there.

## Use it when

- "The fewest steps, moves or changes", and each costs the same
- Something spreads: fire, water, rumours
- A grid where you can walk to the neighbours

## Template

O(V + E) time, O(V) space.

```py
from collections import deque

def distances(graph, start):
    """How many steps each reachable node is from start."""
    steps = {start: 0}
    queue = deque([start])
    while queue:
        node = queue.popleft()
        for neighbour in graph[node]:
            if neighbour not in steps:
                steps[neighbour] = steps[node] + 1
                queue.append(neighbour)
    return steps
```

## Watch out for

- Mark a node when it joins the queue, not when it leaves, or it joins twice
- Roads of different lengths need Dijkstra

## Talking points

- Depth-first search finds a way; breadth-first search finds the shortest
- Several starting points can all go in the queue at the beginning
