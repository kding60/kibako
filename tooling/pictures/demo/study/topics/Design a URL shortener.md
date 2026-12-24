---
kibako: topic
area: high-level design
important: true
familiarity: 3
---
## In short

Turn a long link into a short one, and send whoever opens the short one to the long one.

## Requirements

- Make a short link; open a short link
- Far more opens than new links, about 100 to 1
- Opening has to be fast and always up; a new link may take a second

## Core pieces

- API: makes links and answers opens with a redirect
- Key maker: hands out codes nobody has used
- Store: code → long link, a plain key-value table
- Cache: the links people are opening today

## Details

Seven letters and digits give 62⁷, about 3.5 trillion codes. Number the links and write the number in base 62: no collisions, nothing to check.

Opening looks in the cache, then in the store, then redirects.

## Deep dives

### Numbers without a bottleneck

Give each server a block of a million numbers. It only goes back when the block runs out, and losing half a block in a crash does not matter.

## Trade-offs

- 302 over 301: browsers ask again each time, so opens can be counted, for a little more traffic
- Counting up over hashing: no collisions, but codes can be guessed

## Follow-ups

- How do links expire?
- What if one link is opened a million times in a minute?
