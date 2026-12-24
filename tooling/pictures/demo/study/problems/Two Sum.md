---
kibako: problem
number: 1
difficulty: easy
category: arrays & hashing
familiarity: 5
lists: [blind75, grind75]
link: https://leetcode.com/problems/two-sum/
---
## Problem

Find the positions of the two numbers in a list that add up to a target. There is exactly one such pair.

## Key idea

For each number you already know the partner it needs. Remember what you have passed, and look it up.

## Approaches

### Dictionary · O(n) time, O(n) space

```py
def two_sum(nums, target):
    seen = {}
    for i, num in enumerate(nums):
        if target - num in seen:
            return [seen[target - num], i]
        seen[num] = i
```

## Attempts

- 2026-11-30: 4 min
