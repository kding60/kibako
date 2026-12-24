---
kibako: problem
number: 146
difficulty: medium
category: linked list
familiarity: 1
lists: [blind75, grind75]
link: https://leetcode.com/problems/lru-cache/
---
## Problem

Build a cache that holds a fixed number of keys. When it is full, a new key pushes out the one that has gone unused the longest. Reading and writing both take O(1).

## Key idea

A dictionary finds a key at once, and an ordered list knows which is oldest. You need both, pointing at each other.

## Approaches

### Ordered dictionary · O(1) for each call

Say how it works underneath: a dictionary plus a doubly linked list.

```py
from collections import OrderedDict

class LRUCache:
    def __init__(self, capacity):
        self.capacity = capacity
        self.items = OrderedDict()

    def get(self, key):
        if key not in self.items:
            return -1
        self.items.move_to_end(key)
        return self.items[key]

    def put(self, key, value):
        self.items[key] = value
        self.items.move_to_end(key)
        if len(self.items) > self.capacity:
            self.items.popitem(last=False)
```

## Review

- [ ] Write it with a linked list (due 2026-12-26)
