---
kibako: problem
number: 11
difficulty: medium
category: two pointers
familiarity: 4
lists: [blind75, grind75]
link: https://leetcode.com/problems/container-with-most-water/
---
## Problem

Given the heights of a row of walls, pick the two that hold the most water between them.

## Key idea

The shorter wall sets the level. Moving the taller one inwards can only lose water, so always move the shorter.

## Approaches

### Two pointers · O(n) time, O(1) space

[[Two Pointers (Opposite Direction)]]

```py
def max_area(height):
    left, right = 0, len(height) - 1
    most = 0
    while left < right:
        most = max(most, (right - left) * min(height[left], height[right]))
        if height[left] < height[right]:
            left += 1
        else:
            right -= 1
    return most
```

## Attempts

- 2026-12-09: 12 min
