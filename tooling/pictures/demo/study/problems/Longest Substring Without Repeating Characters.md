---
kibako: problem
number: 3
difficulty: medium
category: sliding window
familiarity: 4
lists: [blind75, grind75]
link: https://leetcode.com/problems/longest-substring-without-repeating-characters/
---
## Problem

How long is the longest stretch of a string in which no character appears twice?

## Key idea

A longer stretch can only add a repeat, never remove one. So grow on the right, and on a repeat move the left edge just past the earlier copy.

## Approaches

### Sliding window · O(n) time, O(k) space

[[Sliding Window (Longest)]] with a jump: `last` holds where each character was seen.

```py
def length_of_longest_substring(s):
    last = {}
    left = longest = 0
    for right, char in enumerate(s):
        if last.get(char, -1) >= left:
            left = last[char] + 1
        last[char] = right
        longest = max(longest, right - left + 1)
    return longest
```

## Slips

- Moved the left edge backwards on "abba": only jump when the copy is inside the window

## Review

- [ ] Do it again without notes (due 2026-12-31)

## Attempts

- 2026-12-04: 31 min, needed a hint
- 2026-12-18: 14 min
