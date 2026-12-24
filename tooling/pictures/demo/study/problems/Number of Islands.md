---
kibako: problem
number: 200
difficulty: medium
category: graphs
familiarity: 3
lists: [blind75, grind75]
link: https://leetcode.com/problems/number-of-islands/
---
## Problem

A map is a grid of land and water. Count the islands: patches of land joined up, down, left or right.

## Key idea

The grid is a graph. Each time you meet land you have not seen, that is one more island; walk all of it before going on.

## Approaches

### Breadth-first search · O(m · n) time and space

[[BFS on Graphs]], with the four squares around as the neighbours.

```py
from collections import deque

def num_islands(grid):
    rows, cols = len(grid), len(grid[0])
    seen = set()

    def explore(row, col):
        seen.add((row, col))
        queue = deque([(row, col)])
        while queue:
            r, c = queue.popleft()
            for nr, nc in ((r + 1, c), (r - 1, c), (r, c + 1), (r, c - 1)):
                if 0 <= nr < rows and 0 <= nc < cols and grid[nr][nc] == "1" and (nr, nc) not in seen:
                    seen.add((nr, nc))
                    queue.append((nr, nc))

    islands = 0
    for row in range(rows):
        for col in range(cols):
            if grid[row][col] == "1" and (row, col) not in seen:
                islands += 1
                explore(row, col)
    return islands
```

## Slips

- The grid holds "1" as text, not the number

## Attempts

- 2026-12-11: 25 min
