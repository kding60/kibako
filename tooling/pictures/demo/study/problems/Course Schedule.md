---
kibako: problem
number: 207
difficulty: medium
category: graphs
lists: [blind75, grind75]
link: https://leetcode.com/problems/course-schedule/
---
## Problem

Some courses have to be taken before others. Can you finish them all?

## Key idea

You can, unless the courses wait for each other in a circle. Try to put them in order and see whether any are left over.

## Approaches

### Topological sort · O(V + E) time and space

[[Topological Sort]]

```py
from collections import deque

def can_finish(num_courses, prerequisites):
    unlocks = [[] for _ in range(num_courses)]
    waiting = [0] * num_courses
    for course, first in prerequisites:
        unlocks[first].append(course)
        waiting[course] += 1
    ready = deque(c for c in range(num_courses) if waiting[c] == 0)
    taken = 0
    while ready:
        taken += 1
        for course in unlocks[ready.popleft()]:
            waiting[course] -= 1
            if waiting[course] == 0:
                ready.append(course)
    return taken == num_courses
```
