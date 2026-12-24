---
kibako: pattern
kind: algorithm
important: true
familiarity: 5
---
## In short

Start at both ends and walk inwards. Each step rules out one end for good, so a pass over all the pairs becomes one pass over the list.

## Use it when

- A sorted list and a pair that adds up to something
- Comparing the two ends: palindromes, walls, containers
- It has to be done in place

## Template

O(n) time, O(1) space.

```py
def pair_with_sum(numbers, target):
    """Two positions in a sorted list whose numbers add up to target."""
    left, right = 0, len(numbers) - 1
    while left < right:
        total = numbers[left] + numbers[right]
        if total == target:
            return left, right
        if total < target:
            left += 1  # only a bigger number helps
        else:
            right -= 1  # only a smaller number helps
    return None
```

## Watch out for

- `left < right`, not `<=`: one number is not a pair
- The list has to be sorted for a sum; for walls it does not

## Talking points

- Say why the end you drop can never be part of a better answer
