# Stocks

Companies whose shares you own or follow: what they do, what the price asks of them, why you would own one, and what would change your mind. One note per company.

**When to save one:** you follow a company and want to keep the figures or the reasoning. Not for a ticker that only came up in conversation.

**How to write it**

- Name the note after the ticker, `ACME.md`, and put the company's name in `company`.
- Every figure is copied from a source the user gave or asked you to look up, never worked out, rounded or remembered. Leave out what the source doesn't say; a note with only a few of them is fine.
- The figures are one reading, taken on `as_of`; `source` says where from. A newer reading replaces all of them in one edit, with the sections that came from it. Take out what the new source doesn't have, and never mix two days.
- A script may write the figures and the sections from its report, and it replaces them whole. Never put the user's own words there; every other field and section is theirs, **What to watch** too.
- `market_cap`, `sales`, `free_cash_flow`, `cash` and `debt` are in billions. `sales`, `eps`, `pe` and `growth` are of the last four quarters: `eps` is what one share earned, below zero for a loss, and then there is no `pe`; `growth` is sales against the four quarters before. `currency` is only for amounts that aren't in US dollars, such as GBP.
- `margin` is the operating margin and `usual_margin` what it has usually been. Leave both out when the source has only another margin, such as a net one, and when it leaves out one-time items or amortization say so under **Data notes**.
- `yearly_return` and `growth_needed` come from a valuation; leave them out without one. The first is what buying at `price` is expected to return a year, the second how fast sales must grow a year for the return the user wants, and `usual_growth` how fast they are likely to grow over the same years, going by its record. When no growth is enough, say why under **What the price assumes**.
- `support` and `resistance` are the levels below and above the price that the source watches, and `trend` is what the source calls it. They are out of date in days, so never keep them past the figures they came with.
- `next_results` is the date of the next report: `2027-02-11`, or "around 2027-02-11" when it is an estimate. `flags` are the source's own warnings, in its words.
- **What it does** is one or two plain sentences: what it sells, to whom, and how it earns. **What the price assumes** says what has to come true and over how many years, with the limits of the reading; its first sentence shows on the card.
- **Trading levels**, **Valuation** and **Data notes** are for a report's tables and details. Fold a long table so the page stays short: start a callout with `> [!note]- Every level` and put `> ` before each line of the table.
- **Readings** shows how the figures moved. With a new reading add a line, unless that month has one: `- 2026-12-22: 84.20, returns 10.4% a year`. Never change an earlier line.
- **What to watch** is what decides whether it comes true, from the user or a source they gave. **Why I'd own it**, **What would change my mind** and **Decisions** are the user's own reasons. Never fill them in from a report, or argue for buying or selling.
- `favorite`, `status` and `buy_below` are what the user said. Never guess that they bought or sold, and keep how many shares or how much money out unless they ask.
- Something to look at again goes under **To check** with its date: `- [ ] Read the fourth quarter results (due 2027-02-11)`. Say when the date is an estimate.
- `kind` is what the collection is filtered by, so reuse one that is there, such as steady grower, cyclical or early stage.
- A note is never permission to trade.

```yaml
name: Stocks
noun: stock
folder: stocks
icon: scale

fields:
  company: text
  currency: text
  favorite: { type: checkbox, icon: star }
  price: { type: number, decimals: 2, hint: in its 52 weeks, range: { from: low_52w, to: high_52w }, note: "{low_52w}–{high_52w}" }
  pe: { type: number, label: P/E, hint: price to earnings, decimals: 1, note: "earned {eps} a share" }
  eps: { type: number, label: Earned a share, decimals: 2 }
  growth: { type: number, label: Sales growth, hint: in the last year, unit: "%", decimals: 1, high_first: true }
  margin: { type: number, label: Operating margin, hint: against its usual, unit: "%", decimals: 1, high_first: true, range: { mark: usual_margin }, note: "usually {usual_margin}%" }
  usual_margin: { type: number, label: Usual operating margin, unit: "%", decimals: 1 }
  yearly_return: { type: number, label: Return a year, hint: expected at this price, unit: "%", decimals: 1, high_first: true }
  growth_needed: { type: number, hint: "in sales, a year", unit: "%", decimals: 1, range: { mark: usual_growth }, note: "likely {usual_growth}%" }
  usual_growth: { type: number, label: Likely sales growth, unit: "%", decimals: 1 }
  market_cap: { type: number, label: Market value, unit: billion, decimals: 1, high_first: true }
  sales: { type: number, unit: billion, decimals: 1, high_first: true }
  free_cash_flow: { type: number, unit: billion, decimals: 1, high_first: true }
  low_52w: { type: number, label: 52-week low, decimals: 2 }
  high_52w: { type: number, label: 52-week high, decimals: 2 }
  dividend_yield: { type: number, unit: "%", decimals: 1 }
  cash: { type: number, label: Cash and investments, unit: billion, decimals: 1 }
  debt: { type: number, unit: billion, decimals: 1 }
  buy_below: { type: number, label: I'd buy below, decimals: 2 }
  trend: { type: choice, options: [uptrend, sideways, downtrend] }
  support: { type: number, decimals: 2 }
  resistance: { type: number, decimals: 2 }
  next_results: text
  as_of: { type: date, label: Figures from }
  source: text
  flags: { type: list, label: Take care }
  status: { type: choice, options: [watching, own, passed] }
  sector: text
  kind: text
  tags: list

sections:
  What it does: text
  What the price assumes: text
  What to watch: list
  Why I'd own it: { type: text, style: note, also: [Thesis] }
  What would change my mind: list
  To check: { type: tasks, remind: true }
  Decisions: log
  Trading levels: text
  Valuation: text
  Data notes: text
  Readings: log

card:
  subtitle: [company, currency]
  bookmark: favorite
  excerpt: What the price assumes
  show: [trend, as_of]

page:
  badges: [status, sector, kind, tags]
  stats: [price, pe, growth, margin, yearly_return, growth_needed]
  side: [market_cap, sales, free_cash_flow, cash, debt, dividend_yield, flags, buy_below, next_results, trend, support, resistance, as_of, source, To check]
  side_top: true
  ask:
    - { label: Explain this simply, say: "Explain in plain words what this company does and what its price assumes. Don't tell me whether to buy it." }

collection:
  style: table
  columns: [price, pe, growth, margin, yearly_return, flags]
  date: as_of
  filter: [favorite, status, kind, tags]
  sort: [yearly_return, market_cap, kind, status]
```
