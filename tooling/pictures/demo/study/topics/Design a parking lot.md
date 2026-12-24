---
kibako: topic
area: low-level design
familiarity: 2
---
## In short

Model a car park with several floors: give each vehicle a spot that fits, and charge it when it leaves.

## Requirements

- Motorcycles, cars and vans, with spots in three sizes
- A ticket on the way in, a price on the way out
- Say at once when it is full

## Core pieces

- ParkingLot: takes a vehicle in and lets it out
- Floor: knows its free spots by size
- Spot: has a size, and holds one vehicle or none
- Ticket: which spot, and since when
- Pricing: turns a ticket into an amount

## Trade-offs

- Free spots kept in a set for each size, so finding one does not mean walking the floors
- Pricing is its own class, so weekend prices do not touch the rest

## Follow-ups

- Two cars arrive at two gates for the last spot. Who gets it?

## Review

- [ ] Say it out loud in 30 minutes (due 2027-01-09)
