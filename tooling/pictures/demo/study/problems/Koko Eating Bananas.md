---
kibako: problem
number: 875
difficulty: medium
category: binary search
familiarity: 3
lists: [neetcode150]
link: https://leetcode.com/problems/koko-eating-bananas/
---
## Problem

Koko eats from one pile of bananas an hour, up to a fixed number. What is the slowest speed that still finishes every pile in h hours?

## Key idea

If one speed is fast enough, so is every faster one. That is a sorted row of no, no, yes, yes: search it for the first yes.

## Approaches

### Binary search on the answer · O(n log m) time, O(1) space

[[Binary Search (First True)]] over the speeds, where m is the biggest pile.

```py
def min_eating_speed(piles, h):
    low, high = 1, max(piles)
    slowest = high
    while low <= high:
        speed = (low + high) // 2
        hours = sum((pile + speed - 1) // speed for pile in piles)
        if hours <= h:
            slowest = speed
            high = speed - 1
        else:
            low = speed + 1
    return slowest
```

## Attempts

- 2026-12-16: 22 min, forgot to round up
