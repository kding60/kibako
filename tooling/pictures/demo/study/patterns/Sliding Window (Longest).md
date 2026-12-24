---
kibako: pattern
kind: algorithm
important: true
familiarity: 3
---
## In short

Grow a window on the right. Whenever it breaks the rule, shrink it from the left until it is fine again, and note how long it got.

## Use it when

- "The longest substring or subarray that …"
- Making the window longer can only break the rule, never mend it
- The items have to be next to each other

## Template

O(n) time: each item enters once and leaves once.

```py
def longest_window(items, limit):
    """The longest run with at most `limit` different items."""
    counts = {}
    left = longest = 0
    for right, item in enumerate(items):
        counts[item] = counts.get(item, 0) + 1
        while len(counts) > limit:  # broken: give items back
            gone = items[left]
            counts[gone] -= 1
            if counts[gone] == 0:
                del counts[gone]
            left += 1
        longest = max(longest, right - left + 1)
    return longest
```

## Watch out for

- For the shortest window, measure inside the `while` instead of after it
- Negative numbers break a window over sums; use a prefix sum

## Talking points

- The inner loop does not make it O(n²), because `left` never goes back

## Review

- [ ] Write the shortest-window version (due 2027-01-06)
