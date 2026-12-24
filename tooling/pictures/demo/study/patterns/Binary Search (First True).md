---
kibako: pattern
kind: algorithm
important: true
familiarity: 4
---
## In short

Ask a yes/no question that is no for a while and then yes for good. Halve the range until only the first yes is left.

## Use it when

- The input is sorted, or the answers are: if 5 works, 6 works too
- "The smallest … that still …" or "the least … within …"
- The range is huge but checking one value is cheap

## Template

O(log n) checks.

```py
def first_true(low, high, works):
    """The smallest value in low..high that works, or None."""
    first = None
    while low <= high:
        mid = (low + high) // 2
        if works(mid):
            first = mid  # good enough, but look for a smaller one
            high = mid - 1
        else:
            low = mid + 1
    return first
```

## Watch out for

- Move past `mid` on both sides, or two values can loop for ever
- Decide what "nothing works" returns before writing the loop

## Talking points

- Name the yes/no question first; the rest is always the same loop
- The last true is the first false, minus one
