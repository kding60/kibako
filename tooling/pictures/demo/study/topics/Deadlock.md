---
kibako: topic
area: operating systems
familiarity: 4
---
## In short

Two threads each hold a lock the other one needs, so both wait for ever.

## Details

It takes four things at once. Take one away and it cannot happen:

1. Only one thread can hold the lock.
2. A thread holds one lock while it waits for another.
3. Nobody can take a lock away from a thread.
4. The threads wait for each other in a circle.

The usual cure is the fourth: everyone takes the locks in the same order.

## Follow-ups

- How is a livelock different?
- What does a database do when it finds one?
