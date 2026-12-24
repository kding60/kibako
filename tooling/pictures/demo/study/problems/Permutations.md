---
kibako: problem
number: 46
difficulty: medium
category: backtracking
familiarity: 2
lists: [blind75, grind75]
link: https://leetcode.com/problems/permutations/
---
## Problem

List every order that a handful of different numbers can go in.

## Key idea

At each place, try every number that has not been used yet, then take it back.

## Approaches

### Backtracking · O(n · n!) time, O(n) space

[[Backtracking]]

```py
def permute(nums):
    found, path = [], []

    def extend():
        if len(path) == len(nums):
            found.append(path[:])
            return
        for num in nums:
            if num not in path:
                path.append(num)
                extend()
                path.pop()

    extend()
    return found
```

## Slips

- Saved the path instead of a copy, and got a list of empty lists

## Attempts

- 2026-12-15: 40 min, looked at the answer
