---
kibako: topic
area: databases
familiarity: 4
---
## In short

A sorted copy of a column that points at the rows, so a search skips most of the table. Reads get faster and writes get slower.

## Details

Most are B-trees: wide and shallow, so a table of millions is three or four steps deep. Because it is sorted, it also answers ranges and `ORDER BY`.

An index on `(city, age)` helps a search by city, or by city and age, but not by age alone.

## Trade-offs

- Every insert has to update every index
- For a column with two values, reading the whole table is often quicker

## Follow-ups

- When does the database ignore an index?
