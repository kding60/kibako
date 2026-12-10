# 01 — Pack Contract, View Config & Starter Packs

Package: `@core/domain` (contract, ViewConfig, registry, lint) and `@core/packs` (pack instances).

## 1. Pack contract

```ts
// @core/domain/src/packs/types.ts
export type CaptureMode = "auto" | "suggest" | "explicit";

export interface PackDefinition<S extends z.ZodObject = z.ZodObject> {
  type: string; // slug, /^[a-z][a-z0-9_]{1,63}$/, e.g. "relationships"
  version: number; // int >= 1; current schema version
  displayName: string; // "Relationships"
  description: string; // one line, shown in get_schema list + dashboard
  icon: string; // lucide icon name, e.g. "users", "chef-hat"
  captureMode: CaptureMode; // pack default
  schema: S; // Zod object, MUST be .strict() at the top level and in nested objects
  identityFields: string[]; // top-level keys for dedup (ADR-9), e.g. ["name"]
  titleField: string; // top-level key used in receipts/headers, e.g. "name"
  skill: string; // markdown: when/why/how to capture (becomes SKILL.md + get_schema.instructions)
  view: ViewConfig; // default view config (§2)
  migrations?: Record<number, (data: unknown) => unknown>; // key = from-version; v -> v+1
  toEmbeddingText?: (data: z.infer<S>) => string; // default: flatten string leaves
}
export function definePack<S extends z.ZodObject>(def: PackDefinition<S>): PackDefinition<S>; // validates def (§4) and returns it frozen
```

`PackRegistry` (domain):

```ts
export interface PackRegistry {
  list(): PackDefinition[];
  get(type: string): PackDefinition | undefined;
  require(type: string): PackDefinition; // throws UnknownPackError
  jsonSchema(type: string): object; // z.toJSONSchema(schema), cached
}
export function createPackRegistry(packs: PackDefinition[]): PackRegistry; // rejects duplicate types
```
`@core/packs` exports `relationshipsPack`, `recipesPack`, and `defaultPacks = [relationshipsPack, recipesPack]`.

Upcasting helper: `upcast(pack, data, fromVersion) => { data, version }` applies `migrations[v]` sequentially; throws if a step is missing.

## 2. ViewConfig (declarative, Zod-validated, no code)

All field references are **dotted paths relative to the record's `data`**, written as `"data.title"` (prefix mandatory, design-doc style). Array index/expressions are not allowed. Regex: `/^data(\.[a-z_][a-z0-9_]*)+$/`.

```ts
type FieldRef = string; // "data.x.y"
type Renderer = "text" | "number" | "badge" | "currency" | "rating" | "date" | "markdown" | "link";
interface FieldDisplay {
  field: FieldRef;
  label?: string;
  renderer?: Renderer;
  unit?: string;
  format?: {
    currency?: string /*ISO 4217*/;
    dateStyle?: "short" | "medium" | "long" | "relative";
    max?: number /*rating max, default 5*/;
  };
}

type Action =
  | { type: "open_detail" }
  | { type: "open_url"; field: FieldRef }
  | { type: "patch_field"; field: FieldRef; toggle: true } // booleans only
  | { type: "patch_field"; field: FieldRef; value: string | number | boolean | null }
  | { type: "trigger_mcp_prompt"; prompt: string } // web: copies prompt to clipboard; {{title}} interpolated
  | { type: "delete" }; // web: archive with confirm

type Element =
  | { type: "badge_list"; field: FieldRef; max?: number } // field is string or string[]
  | { type: "metric_row"; metrics: { label: string; field: FieldRef; unit?: string; renderer?: Renderer }[] }
  | { type: "field"; display: FieldDisplay }
  | { type: "button"; label?: string; icon?: string; action: Action }; // label or icon required

interface CardSpec {
  type: "card";
  header: { title: FieldRef; subtitle?: FieldRef; left?: Element[]; right?: Element[] };
  body: Element[];
  footer?: { left?: Element[]; right?: Element[] };
}

interface TableSpec {
  columns: (FieldDisplay & { sortable?: boolean })[];
}
interface BoardSpec {
  group_by: FieldRef;
  columns?: string[];
  card: CardSpec;
} // columns = ordered values; others -> "Other"
interface TimelineSpec {
  date_field: FieldRef;
  title_field: FieldRef;
  body_field?: FieldRef;
}

type Block =
  | { type: "key_value"; title?: string; fields: FieldDisplay[] }
  | { type: "stat_row"; title?: string; stats: { label: string; field: FieldRef; unit?: string }[] }
  | { type: "tag_list"; title?: string; field: FieldRef }
  | {
      type: "checklist";
      title?: string;
      field: FieldRef; // field: array of strings or objects
      label_key?: string;
      checked_key?: string; // for object items; checked_key => persisted toggle via patch
      scalable?: boolean;
      quantity_key?: string;
      unit_key?: string;
    } // scalable => 0.5x/1x/2x/4x multiplier on quantity_key
  | { type: "numbered_steps"; title?: string; field: FieldRef } // string[]
  | {
      type: "timeline";
      title?: string;
      field: FieldRef;
      date_key: string;
      title_key: string;
      body_key?: string;
    } // array of objects, sorted desc by date_key
  | { type: "markdown"; title?: string; field: FieldRef };

interface DetailSpec {
  header: { title: FieldRef; subtitle?: FieldRef | { fields: FieldRef[]; separator: string }; badges?: FieldRef[] };
  layout: "one_column" | "two_column";
  main: Block[];
  sidebar?: Block[]; // required iff two_column
}

interface ViewConfig {
  collection: {
    default_layout: "cards" | "table" | "board" | "timeline";
    cards?: CardSpec;
    table?: TableSpec;
    board?: BoardSpec;
    timeline?: TimelineSpec; // default_layout's spec required
    sort?: { field: FieldRef | "updated_at" | "created_at"; dir: "asc" | "desc" }; // default updated_at desc
  };
  detail: DetailSpec;
  preview?: CardSpec; // MCP Apps card; falls back to collection.cards
}
```

Exports: `viewConfigSchema` (Zod, strict), `ViewConfig` type, `viewOverrideSchema` (deep-partial of ViewConfig, strict), `resolveViewConfig(base, override) => ViewConfig` (deep merge: objects merged, arrays replaced; result re-validated; invalid override → return base + error list), `collectFieldRefs(view) => FieldRef[]`, `getField(data, ref)` (safe path read, returns undefined on miss, never throws; refuses `__proto__`, `constructor`, `prototype` segments).

## 3. Pack lint (`lintPack(pack) => LintIssue[]`)

Run by `definePack` (throws on errors) and in a test over `defaultPacks`:

1. `type` matches slug regex; `version` ≥ 1; `titleField` and every `identityFields` entry is a top-level key of the schema.
2. `viewConfigSchema.parse(view)` succeeds.
3. Every `FieldRef` in the view resolves to a property path in `z.toJSONSchema(schema)` (walking `properties`, and `items.properties` for array element keys used by `label_key`/`checked_key`/`quantity_key`/`unit_key`/`date_key`/`title_key`/`body_key`).
4. `patch_field` with `toggle` targets a boolean; `checklist.scalable` requires `quantity_key`; `checked_key` targets a boolean in item schema.
5. `migrations` has keys `1..version-1` exactly.
6. Schema objects are strict (`additionalProperties: false` in JSON Schema).

## 4. Starter packs

### 4.1 Relationships (`relationships`, v1, captureMode `auto`, identity `["name"]`, title `name`, icon `users`)

```ts
z.object({
  name: z.string().trim().min(1).max(200),
  relationship_type: z
    .enum(["friend", "family", "colleague", "client", "mentor", "acquaintance", "partner", "other"])
    .optional(),
  company: z.string().max(200).optional(),
  role: z.string().max(200).optional(),
  location: z.string().max(200).optional(),
  met_at: z.string().max(300).optional(),
  birthday: isoDate.optional(), // "YYYY-MM-DD" or "--MM-DD" (year unknown)
  dietary_restrictions: z.array(z.string().min(1).max(100)).max(50).default([]),
  interests: z.array(z.string().min(1).max(100)).max(100).default([]),
  gift_ideas: z
    .array(z.object({ idea: z.string().min(1).max(300), purchased: z.boolean().default(false) }).strict())
    .max(100)
    .default([]),
  last_contact_date: isoDate.optional(),
  touchpoints: z
    .array(
      z
        .object({
          date: isoDate,
          summary: z.string().min(1).max(2000),
          channel: z.enum(["in_person", "call", "video", "message", "email", "event", "other"]).optional(),
        })
        .strict(),
    )
    .max(1000)
    .default([]),
  notes: z.string().max(20000).optional(), // markdown
}).strict();
```
Every field gets `.describe(...)` text — it flows into JSON Schema and is what the agent reads.

View: cards (title `data.name`, subtitle `data.company`, body: badge_list `relationship_type`, badge_list `dietary_restrictions` max 3; footer left field `last_contact_date` renderer date relative; footer right button "Open" open_detail) and table (name, company, relationship_type badge, location, last_contact_date date) — default `cards`. Detail two_column: header title name, subtitle role, badges [relationship_type]; main: timeline(field `data.touchpoints`, date_key `date`, title_key `summary`, body_key `channel`, title "Touchpoints"), markdown(`data.notes`, "Notes"); sidebar: key_value(company, role, location, met_at, birthday date, last_contact_date date), tag_list(dietary_restrictions "Dietary"), tag_list(interests), checklist(gift_ideas, label_key idea, checked_key purchased).

Skill (write it well — this is product surface): capture durable facts about people the user knows; never store sensitive categories (health beyond dietary needs, politics, religion, sexuality) unless the user explicitly asks; search before create (by name) to avoid duplicates; append touchpoints when the user mentions an interaction and update `last_contact_date`; prefer appending to arrays over replacing; keep notes concise; one-line receipt after writing.

### 4.2 Recipes (`recipes`, v1, captureMode `suggest`, identity `["title"]`, title `title`, icon `chef-hat`)

```ts
z.object({
  title: z.string().trim().min(1).max(200),
  cuisine: z.string().max(100).optional(),
  tags: z.array(z.string().min(1).max(50)).max(30).default([]),
  servings: z.number().int().positive().max(100).optional(),
  prep_time_minutes: z.number().int().nonnegative().max(10000).optional(),
  cook_time_minutes: z.number().int().nonnegative().max(10000).optional(),
  macros: z
    .object({
      calories: nonneg.optional(),
      protein_g: nonneg.optional(),
      carbs_g: nonneg.optional(),
      fat_g: nonneg.optional(),
    })
    .strict()
    .optional(), // per serving
  ingredients: z
    .array(
      z
        .object({
          item: z.string().min(1).max(200),
          quantity: z.number().positive().optional(),
          unit: z.string().max(30).optional(),
          note: z.string().max(200).optional(),
        })
        .strict(),
    )
    .min(1)
    .max(200),
  instructions: z.array(z.string().min(1).max(2000)).min(1).max(200),
  personal_tweaks: z.string().max(20000).optional(),
  source_url: z.url().optional(),
  rating: z.number().int().min(1).max(5).optional(),
  bookmarked: z.boolean().default(false),
}).strict();
```
View: cards default (design-doc card example verbatim, adapted: header title/subtitle cuisine, right bookmark toggle button; body badge_list tags, metric_row Prep/Cook (m) + Calories (kcal); footer right "View Recipe" open_detail) + table. Detail two_column: main numbered_steps(instructions), markdown(personal_tweaks "Personal tweaks"); sidebar stat_row(prep, cook, servings), stat_row(macros calories/protein/carbs/fat "Per serving"), checklist(ingredients, label_key item, scalable, quantity_key quantity, unit_key unit), key_value(source_url link, rating rating).

Skill: capture recipes the user cooks/wants to cook; normalize units; quantities numeric; one step per instruction; put user's own modifications in `personal_tweaks`, not the steps; search by title first.

## 5. Generated artifacts

`pnpm packs:export` writes `packages/packs/dist/<type>/{schema.json,view.json,SKILL.md}`. Not committed to runtime paths; for the community spec only.

## Deviations (M1, 2026-12-06)

- **No `toEmbeddingText`** on `PackDefinition`: embeddings are deferred (ADR-12). Search text comes from `flattenSearchText` (spec 03 §3). Re-add the hook together with embeddings.
- **`registry.jsonSchema(type)` uses `z.toJSONSchema(schema, { io: "input" })`** (exported helper `packJsonSchema`). The *input* view is what an agent may send: fields with defaults (`tags`, `touchpoints`, `bookmarked`, …) are not `required`. Output mode would wrongly mark them required. Strict objects still emit `additionalProperties: false`.
- **`resolveViewConfig(base, override)` returns `{ view, errors }`** (`errors: { path: JSON Pointer, message }[]`, empty on success) instead of a bare `ViewConfig`, so "base + error list" on an invalid override is explicit. `null`/`undefined` override → `{ view: base, errors: [] }`.
- **Type names**: the sketch's `Element` / `Block` / `Action` are exported as `ViewElement` / `DetailBlock` / `ViewAction` (avoids clashing with the DOM `Element` global in the web app). Also exported: `CardSpec`, `TableSpec`, `BoardSpec`, `TimelineSpec`, `DetailSpec`, `CollectionSpec`, `FieldDisplay`, `FieldRef`, `Renderer`, `ViewOverride`, and every Zod sub-schema.
- **Cross-field ViewConfig rules** (default_layout's spec present; `sidebar` iff `two_column`) live in `viewConfigSchema` (superRefine) and run on the merged result; `viewOverrideSchema` is the strict deep-partial of the structural shape (arrays stay complete, since they replace on merge). Button "label or icon" is enforced per element.
- **Lint rule 6** also reports a schema that cannot be represented as JSON Schema at all (e.g. `z.date()`), as `strict_schema` on path `schema`. Lint issues are `{ rule: "identity" | "view_schema" | "field_ref" | "field_type" | "migrations" | "strict_schema", path, message }` (rules 1–6 in order).
- **Dates in packs**: `isoDate` is strict `YYYY-MM-DD` (used for `last_contact_date`, touchpoint `date`); `birthday` uses `isoDateOrMonthDay`, which also accepts `--MM-DD` (year unknown), per the field comment.
- **Recipes card** bookmark button carries both `icon: "bookmark"` and `label: "Bookmark"` (label for accessibility).
- `upcast` also throws (DomainError) when `fromVersion` is < 1 or newer than `pack.version`.
- `@core/packs` additionally exports `fixtures` (realistic valid records in stored form, for M4b component tests), the schemas, `RelationshipData` / `RecipeData` types, and keeps the scaffold's `PACKS_PACKAGE` constant (used by the M0 web page until M4b).
- `packs:export` also writes `x-pack` metadata into `schema.json` and YAML front-matter (`name`, `description`) into `SKILL.md`.

## Review fixes (M1+M2 gate, 2026-12-06)

- **URLs are http(s) only** (deviation from the sketch's literal `z.url()`, which accepts `javascript:`, `data:`, `ftp:` …): `recipes.source_url` is `z.url({ protocol: /^https?$/ })`. The same rule applies to every future URL field (the `link` renderer and `open_url` action will render these values as hrefs). Tested: `javascript:`, `JAVASCRIPT:`, `data:`, `ftp:`, `file:`, `mailto:`, protocol-relative and bare hosts are rejected.
- **Dates are calendar-valid**: `isoDate` = `z.iso.date()` (rejects `2026-02-30`, `2025-02-29`); `isoDateOrMonthDay` additionally accepts `--MM-DD` only for days that exist in some year (`--02-29` ok, `--02-30` / `--04-31` rejected).
- **Skills do not hard-code the capture mode** (both packs, shared `packs/src/shared/capture-mode-skill.ts`): the agent reads `capture_mode` from `get_schema({ pack_type })`; the section explains `auto` / `suggest` / `explicit` from the agent's side (in `explicit`, write only on the user's direct command and then pass `mode: "auto"`), that deletes are always staged, and that a `"pending"` result must never be reported as saved. The pack default is still mentioned as a default.
- **View overrides support `null` = delete** (RFC 7386 style): `viewOverrideSchema` accepts `null` at keys that are optional in `ViewConfig` (required keys such as `detail.layout` cannot be nulled), and `resolveViewConfig` deletes them before re-validation — e.g. `{ detail: { layout: "one_column", sidebar: null } }`. `ViewOverride` (`DeepPartial`) types this.
- **Lint rule 1/4 type compatibility** (spec §3 extended): `titleField` and every `identityFields` entry must be string-typed (rule `identity`); view uses must match the field's JSON type (rule `field_type`): renderers `number` / `currency` / `rating` → number or integer, `date` → string; `badge_list` → string or string[]; `tag_list` / `numbered_steps` → string[]; `timeline` / `checklist` → array. Types are read from the input JSON Schema through `anyOf`/`oneOf` (`null` branches ignored, enums/consts count by value type). Other renderers (`text`, `badge`, `markdown`, `link`) and `markdown` / `stat_row` blocks are not type-checked.
- **Public API of `@core/domain` trimmed**: internals are no longer exported from the root — JSON helpers (`UNSAFE_KEYS`, `isUnsafeKey`, `isPlainObject`, `deepEqual`, `toJsonPointer`, `compareJsonPointers`), `editDistance` / `closestMatch`, JSON-Schema walkers (`schemaAtPath`, `propertySchema`, `propertyNames`, `itemsSchema`), `fieldRefSegments`, `collectFieldRefUses` / `FieldRefUse` / `ItemKeyRole`. No other package used them. Still exported: everything in §1/§2 (incl. `packJsonSchema`, `JsonSchemaNode`, `MAX_GATE_ERRORS`, the Zod sub-schemas) and the `@core/domain/testing` subpath.

## Addition (2026-12-06): card design elements

Cards were a flat list of fields. They now get a visual anchor and a "why this matters now" line, added as **new view-config element types**, so every pack opts in through data and future packs reuse them. All are Zod-validated (`views/schema.ts`), walked for field refs (`views/refs.ts`) and checked by pack lint.

| Addition | Shape | Lint |
|---|---|---|
| `card.cover` | `{ field, tint_field?, label_field? }`: a ruled "index card stock" band. Its tint is hashed from `tint_field` (same cuisine → same colour, 8 tints), its large initial comes from `field`, and `label_field` is printed on it. Header `right` elements (e.g. the bookmark) sit on the cover. | `field` must be a string |
| `card.header.subtitle` | A FieldRef **or** `{ fields: FieldRef[2..4], separator }`. Missing parts are skipped ("VP Engineering at Acme", or just "Acme"). | each field resolves |
| element `avatar` | `{ field, tint_field? }`: up to two initials in a tinted circle (the tint follows e.g. `relationship_type`) | `field` must be a string |
| element `facts` | `{ items: [{ label, field \| field[2..4], icon?, unit?, renderer?, format? }] }`: icon + value; an array of fields is **summed** (prep + cook = total time); `label` is the accessible name | summed fields must be numbers; otherwise by renderer |
| element `signal` | `{ rules: SignalRule[1..12], max?: 1..3 }`: the first `max` (default 1) matching rules, in order | per rule (below) |

Signal rules (`when`). Each has `label` (tokens `{relative}`, `{count}`, `{value}`), plus optional `icon` and `tone` (`accent` | `warn` | `neutral`):
- `upcoming {field, within_days, annual?}`: a date (YYYY-MM-DD or --MM-DD) within the next N days. `annual` (and --MM-DD) roll to the next occurrence. Lint: string field.
- `older_than {field, days}`: a past date at least N days ago. Lint: string field.
- `present {field}`: a non-empty value.
- `at_least {field, value}`: lint requires a number.
- `count_at_least {field, min, where?: {key, equals}, label_one?}`: lint requires an array; `where.key` must be an item property.
- `created_within {days}`: uses the record's `created_at`.

Evaluation is pure web view logic (`apps/web/lib/view-utils/signals.ts`, with `now` injected): presentation, not business rules. Calendar dates are UTC days, consistent with the `date` renderer. Relative text uses days under 2 weeks, then rounded weeks (< 60 days), months (< 1 year) and years. Icons are names from the renderer's allow-list (`components/views/icons.tsx`); unknown names render nothing. Labels and values render as React text only.

Starter packs (§4) now use these. (Relationships part superseded on 2026-12-07; see "Change (2026-12-07): honest contact wording…" below.) Recipes: cover tinted and labelled by cuisine; facts for total time, kcal and rating; up to 3 tags; signals "Added {relative}" (3 days) → "One of your favourites" (rating 5) → "Has your tweaks". Relationships: avatar tinted by relationship type; subtitle "role at company"; facts for relationship and location; signals "Birthday {relative}" (30 days, annual) → "Last spoke {relative}" (warn, > 60 days) → "{count} gift ideas to buy" → "Last spoke {relative}". The "View Recipe" / "Open" footer buttons were removed: the whole card is already a link.

The MCP chat preview card (spec 04 §4) uses the joined subtitle, falling back to the cover label (e.g. cuisine), and the `facts` items. Covers, avatars and signals are dashboard-only.

### Review fixes (card design, 2026-12-06)

- `icon` on buttons now uses the same `iconSchema` as facts and signals. The renderer looks icons up by **own key** only, so `"constructor"` / `"__proto__"` render nothing instead of crashing the collection.
- A signal rule whose label uses a token with no value (e.g. `{count}` in an `upcoming` rule, or `{relative}` on a non-date) **does not match**, rather than showing the literal token.
- `relativeDays` never says "in 12 months" (→ "next year"). Initials are uppercased with a fixed `en-US` locale, so server and browser agree.
- **Known limitation (time zone):** "today" for signals and relative dates is the **UTC** calendar day, as everywhere else in the dashboard. For a viewer far from UTC the day can be off by one in the evening or morning (e.g. US Pacific after 4 pm: a birthday tomorrow shows "today"). Fix when needed: store the user's IANA zone (settings or a cookie set by the browser) and compute today in that zone.
- Not linted (accepted): `where.equals` against the item property's type; unknown icon names (they render nothing).

### Card content change (2026-12-06)

A collection card answers two questions: who or what is this, and why should I care now. Situational details belong on the detail page. The Relationships card no longer shows the `dietary_restrictions` badge list; dietary needs stay in the detail sidebar ("Dietary"). The card is now avatar + name, "role at company", one facts line (relationship + location) and the signal line. The Recipes card is unchanged.

## Addition (2026-12-07): human form hints and joined detail subtitles

Two small contract additions from the dashboard's third polish pass (spec 05). Neither changes stored data, the agent-facing JSON Schema or any MCP tool output.

- **`PackDefinition.fieldHints?: Record<string, string>`**: dashboard-only hints for the edit / new / "Edit & approve" forms, keyed by top-level schema key and written for the person ("A link to where it came from."). The schema's `describe()` text stays the agent contract; a field without a hint falls back to the dashboard's rewrite of that description. Lint (rule 1 `identity`): every key is a top-level schema key and no hint is empty. The web app reads hints from `defaultPacks`; `getSchema` and `get_schema` do not carry them.
- **`detail.header.subtitle`** accepts the same union as `card.header.subtitle`: a FieldRef or `{ fields: FieldRef[2..4], separator }`. Lint rule 3 resolves each field (`view/detail/header/subtitle/fields/N`). Saved overrides with a plain FieldRef stay valid.
- Starter packs: Relationships detail subtitle is "role at company" and the sidebar key-value list no longer repeats company and role. Both packs' card signal rules end with one that always matches (Recipes: "{count} ingredients"; Relationships: "No catch-up logged yet"), so every card has a footer line. Both packs define `fieldHints` for every top-level field except `bookmarked`.


## Addition (2026-12-07): keyword fields and dashboard leads

From the dashboard bug sweep (spec 05, same date). No change to stored data shape, MCP tool contracts or the agent-facing JSON Schema (`toLowerCase` / `trim` emit nothing there; `get_schema` carries neither new property).

- **Keyword fields are normalised by the schema.** Fields documented as lowercase labels are now built from `keyword(max)` (`packs/src/shared/keyword.ts` = `z.string().trim().toLowerCase().max(max)`): Recipes `cuisine` and `tags[]`, Relationships `dietary_restrictions[]`. Whatever casing an agent or a person sends ("Thai", " THAI "), the Validation Gate stores "thai", so cover tints, filters and search see one stable value and re-sending a value in another casing is not a change (`prepareUpdate` classifies the parsed output). This is the single place the rule lives. Not normalised, on purpose: `interests` (proper nouns: "F1"), free text (`met_at`, `unit`, `notes`) and the enums (`relationship_type`, `channel`), which forms already show as humanised select options.
  - Side effect on a record that already holds a mixed-case value in one of these fields (possible only if an agent ignored the field description; the seed and fixtures are lowercase): its next update also lowercases that value, which shows in the diff and, for an agent in `auto`, counts as changing an existing value (staged for review once).
  - Tags are not de-duplicated by the schema (unchanged).
- **`PackDefinition.keywordFields?: string[]`**: dashboard-only list of top-level keys that hold such keywords. It lets forms show a stored "thai" as "Thai" and accept any casing without the web app knowing the rule. Lint (rule 1 `identity`, path `keywordFields/N`): each entry is a top-level key whose field schema really turns `" Ab "` (or `[" Ab "]`) into `"ab"`, so a pack cannot declare a field the Gate would not normalise.
- **`PackDefinition.dashboardLead?: string`**: dashboard-only line under the pack's page title, written for the person. `description` stays the assistant-facing one-liner (`get_schema` list, `packs:export`). Without a lead the dashboard falls back to rewording `description`. Lint: not blank. Starter packs: Recipes "Dishes you cook or want to try, with your own tweaks and ratings."; Relationships "The people in your life: who they are, what matters to them, and when you last spoke."
- The `cuisine` form hint now reads "such as Thai or Italian".

## Addition (2026-12-07): redesign pass (detail strip, sidebar placement, signals block, sections)

From the dashboard redesign pass (spec 05, same date). All additions are optional, Zod-validated in `views/schema.ts`, walked for field refs in `views/refs.ts` (so pack lint rules 3 and 4 apply), and part of the override deep-partial. Saved overrides stay valid. No stored data, agent-facing JSON Schema or MCP tool output changes.

| Addition | Shape | Lint / rules |
|---|---|---|
| block `signals` | `{ type: "signals", title?, rules: SignalRule[1..12] }`: every matching rule, **at most one per field** (the first in rule order; `created_within` counts as the field `created_at`). "Birthday in 10 days", "Last spoke 8 weeks ago" and "2 gift ideas to buy" stand side by side; an accent and a neutral rule on the same date never both show | rule fields as for card signals |
| `detail.strip` | `(stat_row \| signals)[0..4]`: a band under the header across the full width (recipes: time, servings and the per-serving numbers; people: the "why now" lines) | refs at `/detail/strip/N/...` |
| `detail.sidebar_position` | `"start" \| "end"` (default end). `start`: the sidebar leads (left on wide screens, first on phones) and stays in view while the main column scrolls | requires `two_column` |
| `detail.sidebar_title` | a heading over the whole sidebar ("Things to remember"); its blocks' titles become level-3 labels | requires `two_column` |
| `detail.follow_along` | `{ label }`: a reading mode toggle ("Cooking mode"): larger steps that can be ticked off, larger checklist rows, a screen wake lock where available. Offered only when the main column has a `numbered_steps` block. Presentation only, nothing saved | — |
| markdown `style: "note"` | the person's own note: butter card stock ruled at the text's line height. In the main column next to a leading sidebar it sits in a margin beside the other blocks on wide screens | — |
| checklist `servings_field` | a number field: a scalable checklist offers portions ("Serves 1 / 2 / 4 / 8") instead of ½×/1×/2×/4× | must be a number (`field_type`); requires `scalable: true` (view_schema) |
| timeline `icons` | `Record<body_key value, icon>` (e.g. `{ call: "phone" }`); unmapped values show a dot | icon names as elsewhere (unknown render nothing); keys not checked against the enum (accepted) |
| timeline `empty` | a sentence shown, with an invitation to add an entry, when there are no entries. Without it an empty timeline is left out as before | — |
| `collection.sections` | `{ groups: [{ title, rules: SignalRule[1..6] }][1..4], rest: { title, letters? } }`. Cards layout only and only when not searching: each record joins the **first** group with a matching rule (the rule's label is the reason); date rules order a group by urgency (soonest upcoming, longest ago first); `rest` lists every record A–Z by title, with letter dividers when `letters` (accents folded, non-letters under "#"). Empty groups are hidden. The table and search results stay flat | rule fields at `/collection/sections/groups/N/rules/M/field` |

Starter packs:
- **Relationships** (superseded on 2026-12-07 by "Change (2026-12-07): honest contact wording…" below): the card's signal rules are now shared constants. `collection.sections`: "Coming up" (birthday within 30 days), "Worth a catch-up" (last contact over 60 days ago), rest "Everyone" with letters. Detail: `strip` = one `signals` block (birthday soon → birthday later → overdue → last spoke → gifts to buy); main = the touchpoints timeline with channel icons and `empty: "No catch-ups logged yet."`; `sidebar_title: "Things to remember"`, sidebar = how you met, birthday, lives in; interests; dietary needs; gift ideas; notes (`style: "note"`, moved from main). The detail no longer prints the last-contact date as a fact: the strip says "Last spoke 8 weeks ago" and the timeline has the dates. Supersedes the §4.1 detail description.
- **Recipes:** `strip` = the two stat rows (Prep / Cook / Serves; Per serving). Main = "Method" (numbered steps) + "Your tweaks" (`style: "note"`); `sidebar_position: "start"`, sidebar = ingredients (`servings_field: "data.servings"`) + source / rating; `follow_along: { label: "Cooking mode" }`. Recipes do not use `sections` (it is available: e.g. "Favourites" with `at_least rating 5`, "Recently added" with `created_within`).

## Addition (2026-12-07): form layout (`view.form`)

From the forms redesign (spec 05, same date). Optional, Zod-validated (`formSpecSchema` in `views/schema.ts`), part of the override deep-partial (a user override may replace it, or delete it with `null`). No stored data, agent-facing JSON Schema or MCP tool output changes; the MCP tools ignore it.

```ts
form?: {
  noun?: string; // lowercase, "person" → "New person", "Add person"
  sections: Array<{          // 1..12, in form order
    title: string;           // 1..60, unique (case-insensitive); its slug is the section id ("how-to-reach-them")
    description?: string;    // one line for the person
    fields: FieldRef[];      // 1..40 top-level refs ("data.x")
    essential?: boolean;     // shown in the quick New form; the rest are named disclosures there
    collapsed?: boolean;     // folded in the edit form while it holds nothing
  }>;
}
```

Rules:
- Every form field ref resolves (lint rule 3, path `view/form/sections/N/fields/M`). A field may appear in **one** section only, only top-level keys are allowed, and titles are unique (`viewConfigSchema` refinements, lint rule 2).
- **Lint rule 7 `form`** (new): when any section is `essential`, every required top-level field (input JSON Schema `required`) is in an essential one, so the quick form can always be submitted.
- Fields no section names are not an error: the dashboard renders them in an "Other details" section at the end, so a field added to a schema later is never missing from the form. (A starter-pack test still requires both packs to place every field.) At render time a section holding a required field is treated as essential even if an override says otherwise, and refs a stale override names but the schema lacks are skipped.
- Starter packs: Relationships (`noun: "person"`): Who they are (name, relationship, role, company, location; essential) · How to reach them (emails, phone, links; collapsed) · How you know them (met at, birthday) · Follow-ups (essential) · What matters to them (interests, dietary needs, gift ideas) · Touchpoints (touchpoints, last contact date) · Notes (essential). Recipes (`noun: "recipe"`): The dish (title, cuisine, tags; essential) · Ingredients (essential) · Method (essential) · Time and servings · Nutrition (collapsed) · Your notes (tweaks, rating, bookmarked, source URL).

## Change (2026-12-07): honest contact wording, follow-ups, contact details, all records, viewer's day

From the owner's product review of the Relationships pack. Additive JSON fields only: **no data migration**. Saved view overrides stay valid, except that an override which supplied its own `collection.sections` keeps whatever groups it had.

**Why.** The old card line "Last spoke 8 weeks ago" (amber after 60 days), the "Worth a catch-up" section and "No catch-up logged yet" claimed knowledge the app does not have. The assistant only hears about some of the conversations, so "you have not spoken in 8 weeks" was often false, and it nagged. What the app does know for certain is what the person said they would do. So the follow-ups the person committed to now drive the page, the amber colour and Home, and the contact date becomes a quiet "last noted".

### New view-config pieces (domain `views/schema.ts`, refs in `views/refs.ts`, all in the override deep-partial)

| Addition | Shape | Lint / rules |
|---|---|---|
| rule `latest_date` | `{ when: "latest_date", sources: [{ field, key? }][1..4], within_days?, older_than_days? }`: the newest past-or-today date across the sources (a date field, or `key` of every item in an array). It is computed by one pure domain function (`latestDate`, `views/signals.ts`), so "last contact" means **the later of `last_contact_date` and the newest touchpoint** everywhere | source fields: string, or array with `key` a string item property |
| rule `open_item` | `{ when: "open_item", field, label_key, date_key?, done_key?, due?: "overdue" \| "upcoming" \| "undated" \| "any", within_days?, label_one? }`: items not done (`done_key` true = done). `{value}` = the most urgent item's label, `{count}` = matching items, `{relative}` / `{day}` = its due date. Urgency: overdue (oldest first), then upcoming (soonest), then undated | `label_key` string, `date_key` string, `done_key` boolean (item properties) |
| rule `context` | any rule may carry `context: SignalContextRule[1..3]` (the same kinds, not nested): when the rule matches, matching context labels are joined with " · " ("Birthday Dec 18 · 2 gift ideas"). Context fields count as used for the strip's one-line-per-field rule | as for the rule kind |
| token `{day}` | a calendar phrase: "today", "tomorrow", "yesterday", the weekday for 2–6 days ahead, otherwise "Dec 19" (plus the year when it differs). `{relative}` stays "in 3 days" / "4 months ago" | — |
| checklist `due_key` | an item date: open items are ordered overdue → upcoming → undated, done last. Each item shows "due Friday" (muted), or "was due 3 days ago" (amber) when it is overdue and open | string item property |
| block `links` | `{ type: "links", title?, items: [{ field, kind: "email" \| "phone" \| "url", label_key?, url_key? }][1..6] }`: quiet contact actions. An email becomes `mailto:` (only for one plain address, with no `?`/`&`), a phone number becomes `tel:` (digits and a leading +), a URL is http(s) only and opens in a new tab with `rel="noopener noreferrer nofollow"`, showing its domain | field kinds; `label_key` / `url_key` string item properties |
| `collection.highlights` | `{ rules: SignalRule[1..12] }`: what the pack contributes to Home's "Worth a look" (the first matching rule per record; overdue and dated items first by urgency) | rule refs at `/collection/highlights/rules/N/...` |

Signal evaluation moved from the web (`lib/view-utils/signals.ts`, which now re-exports it) to **`@core/domain` `views/signals.ts`** (`evaluateSignals`, `evaluateSignalStrip`, `groupBySignals`, `collectHighlights`, `latestDate`, `openItems`, `dayPhrase`, `todayNumber`). It is still presentation, not a write rule, but it is pure and shared, so a future digest or MCP briefing gives the same answer as the dashboard. The function `projectForCollection(data, collection)` (`views/project.ts`) keeps only the fields a collection reads, so a page of every record sends only what the cards need.

**"Today" is the viewer's day.** Every evaluation takes a clock `{ now, timeZone? }`. The dashboard passes the `tz` cookie (spec 05), falling back to UTC. Signals, sections, Home, the detail strip, timeline dates and checklist due notes all use it. This supersedes the "Known limitation (time zone)" note in the card design review fixes above. Stored dates are still plain calendar dates with no zone.

### Relationships schema additions (all optional, defaults `[]`)

- `follow_ups: [{ what (trim, 1–300), due?: isoDate, done: boolean = false, created?: isoDate }]` (max 200). These are things the user said they would do for or with this person. Agent-facing description: to add one, send the existing list plus the new item; changing or ticking off an existing item is **staged for review** in `auto` mode. That is the existing write policy (`classifyUpdate`: an array change is additive only if every previous item survives unchanged), not a new rule. A person ticking an item off in the dashboard writes directly.
- `emails: string[]` (trimmed, lowercased, email format, max 20), `phone: string` (1–40), `links: [{ label (1–60), url (http(s), max 2000) }]` (max 20).
- **Contact privacy rule** (skill + field descriptions; rationale: data minimisation, the people stored are third parties who never agreed to be in this app, and accuracy): store only contact details the user gives, or that appear in the user's own mail or calendar when the user asks the assistant to look. Never search the web, social networks or people-search sites for someone. Never store sensitive traits. Use stored emails to match people, and never create a person from an email address without asking. Delete details when asked. Contact details appear only in the detail sidebar ("Contact"), never on cards or in the table.
- `last_contact_date` is kept, so existing data still works. Its description now says the dashboard shows the later of it and the newest touchpoint, so logging a touchpoint no longer requires updating it as well.

### Relationships view (supersedes the 2026-12-06/07 Relationships notes above)

- **Card signal:** the most urgent open follow-up: overdue ("Follow up: Send her the plan · was due 3 days ago", amber, `list-todo` icon), then dated ("· due Friday"), then undated. If there is none, "Birthday Dec 18" within 14 days (neutral). If not, "Last noted 4 months ago" (neutral). If none apply, **no line**: the "No catch-up logged yet" last-resort rule is removed, because a missing line is more honest than a filler line. `older_than` remains a rule kind but the pack no longer uses it.
- **Sections:** one group, "Follow-ups" (overdue, dated, undated), then "Everyone" A–Z. "Coming up" (birthdays) is **dropped**: a birthday section is the reminder feature the owner did not want, and birthdays still show as context on the card, the strip and Home. "Worth a catch-up" is removed.
- **Table:** the "Last contact" column is removed, because it showed only the stored field and would contradict the cards.
- **Detail strip:** a follow-up that is overdue or due within 7 days → a birthday within 14 days, with "· N gift ideas" as context → a later birthday ("Birthday in 5 months") → "Last contact on record: 8 weeks ago" → "N gift ideas to buy". Only the overdue follow-up is amber.
- **Detail main:** a "Follow-ups" checklist (`label_key: what`, `checked_key: done`, `due_key: due`) before Touchpoints. The timeline's empty text is "No touchpoints logged yet."
- **Sidebar:** a "Contact" `links` block (emails, phone, links) comes first, then the earlier blocks.
- **Highlights (Home):** follow-ups that are overdue or due within 7 days, and birthdays within 14 days with gift-idea context. Contact age never appears.
- Lead: "The people in your life: who they are, what they told you, and what you said you would do."
- **Channel enum unchanged:** a calendar meeting maps to `video`, `call`, `in_person` or `event`. Adding a "meeting" value would split the same thing in two.
- Skill: new sections "Follow-ups (open loops)", "Before the user sees someone (briefing)", "Email and calendar (only when asked)" and "Contact details and privacy". Creating a person no longer sets `last_contact_date` by hand.

## Change (2026-12-07): recipe photos and the no-photo cover

From the owner's review of the recipe cover: keep a banner on recipe cards and the recipe page, drop the ruled "index card" stripes and the giant cropped initial, show real photos, and give recipes without one a calm fallback. Additive: **no data migration**; saved view overrides stay valid (`cover.field` keeps its place, every new key is optional).

**Recipes schema: `photo?: { src, alt, credit?: { author, license, source_url } }`** (strict objects). The shape lives in `@core/domain` (`views/photo.ts`: `photoValueSchema`, `PHOTO_SRC_PATTERN`, `readPhoto`) because renderers must re-parse whatever a cover's `photo_field` points at (a user override can point it anywhere).
- `src` is a same-origin path matching `^/recipe-photos/[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?\.(jpg|jpeg|png|webp)$`: one fixed prefix, one segment, so no scheme, host, `//`, `..`, query or fragment can get through. `alt` (1–300, trimmed) says what the photo shows, starting with the dish. `credit.source_url` is http(s) only (the 2026-12-06 URL rule).
- **Who sets it.** Assistants cannot upload, so the field is dashboard/demo-managed. Its description ("Never set, change or remove it … an update without it keeps the photo") and a bullet in the Recipes skill tell agents to leave it out of every write and never send `"photo": null`. Nothing more is enforced: under ADR-7 merge patch an update that omits `photo` keeps it (tested on Postgres for a staged agent update approved by the user, and for a dashboard edit), and an agent-set photo could still only name a bundled file, which is harmless. A server-side "agents may not touch `photo`" rule was not added: it would be a new write-policy rule for a field agents have no reason to send; revisit if one ever does.
- **Uploads are out of scope** (next step): real photos need object storage (Vercel Blob / S3) behind an upload server action, a second allowed `src` prefix (or a storage-key form) and image processing on upload. The schema and renderers are shaped so that is an extension of `PHOTO_SRC_PATTERN` and the form's hidden list, not a redesign.
- Search text still flattens every string leaf, so the photo's alt text and credit are searchable (searching a photographer's name finds the recipe). Accepted.

**`card.cover` additions** (`views/schema.ts`, refs in `views/refs.ts`, part of the override deep-partial):

| Key | Shape | Lint |
|---|---|---|
| `photo_field` | FieldRef to a photo value. A value that does not parse as a photo is ignored (the tint shows) | new expectation `photo` (rule 4 `field_type`): an object with string `src` and `alt` |
| `icon` | `{ rules?: CoverIconRule[0..24], fallback: CoverIcon }`; rule = `{ field, any_of: string[1..40], icon }` | each rule's field: string or string[] |

`CoverIcon` is a closed enum: `noodles`, `bowl`, `salad`, `cake`, `wrap`, `pan`, `fish`, `dish` (generic). A rule matches when the field's value (or any item of a string list) equals a term, or holds it as a whole word or phrase; case, accents and punctuation are folded (`"Slow-Cooked Beef Ragù"` holds `"ragu"`; `"Weeknight Pad Thai"` holds `"pad thai"`; `"Spaghettini"` does not hold `"spaghetti"`). First matching rule wins, else `fallback`. Pure functions `coverIcon(cover, data)` and `coverPhoto(cover, data)` in `views/cover.ts`; `projectForCollection` keeps the photo and the rule fields because they are walked as card refs. `cover.field` is now the record's name, used as alt text when a photo has none (its old job, the initial, is gone).

**`form.hidden?: FieldRef[1..20]`**: top-level fields the dashboard forms do not show; the stored value is kept on save (the form submits every value it was given, so the edit's merge patch omits an untouched hidden field). Rules: a field is either in a section or hidden (`view_schema`), top-level only, and lint rule 7 `form` rejects hiding a required field; at render time a required field in `hidden` is shown anyway. Recipes hide `data.photo`: there is no upload control yet, and a text box for a file path would be worse than nothing. The starter-pack form test counts hidden fields as placed.

**Recipes view:** cover `{ field: title, tint_field: cuisine, label_field: cuisine, photo_field: photo, icon }`. Icon rules, in order: tags noodles/pasta/ramen or title noodles/pad thai/ramen/udon/soba/pho/spaghetti/linguine/lo mein → `noodles`; tag or title salad/slaw → `salad`; tags baking/dessert/cake or title cake/bread/muffins/brownies/cookies/tart/pie/scones → `cake`; title taco(s)/burrito/wrap(s)/quesadilla/fajitas/enchiladas → `wrap`; tags fish/seafood or title salmon/fish/cod/tuna/prawns/shrimp/mackerel/haddock → `fish`; tags eggs/one-pan/stir-fry or title shakshuka/omelette/frittata/eggs/fried/stir fry/pancakes/hash → `pan`; title curry/dal/masala/stew/soup/chili/risotto/ragu/oats/porridge/congee/tagine → `bowl`; else `dish`. For the demo: Pad Thai noodles; Shakshuka and Kimchi Fried Rice pan; Ragù, Oats, Dal, Katsu Curry, Risotto, Chana Masala, Green Curry bowl; Miso Salmon fish; Banana Bread and Lemon Drizzle cake; Greek Salad salad; Carnitas Tacos wrap (demo list superseded by round 2 below). Tests: `packages/domain/test/cover.test.ts`, `packages/packs/test/recipe-photo.test.ts`.

The MCP chat card is unchanged: it shows no cover, photo or icon (spec 04).

## Change (2026-12-07, round 2): demo set and one icon term

No schema or contract change. The Recipes view's `bowl` title terms gain `muesli` (the demo's "Muesli with Yoghurt and Berries", formerly Overnight Oats). The demo recipes and their icons are now: Weeknight Pad Thai and Beef Pho noodles; Shakshuka, Kimchi Fried Rice, Buttermilk Pancakes with Berries (Banana Blueberry Pancakes from 2026-12-08, spec 02 round 4) and Paella Valenciana pan; Slow-Cooked Beef Ragù, Muesli, Pork Katsu Curry, Mushroom and Leek Risotto, Chana Masala and Thai Green Curry bowl; Banana Bread cake; Greek Salad salad; Pork Carnitas Tacos wrap (`packages/packs/test/recipe-photo.test.ts`). A focal point on the photo value (`object-position`) was considered and not added: every cover box is now 3:2 like the photos (the 16:9 tablet hero trims only the top and bottom), so there is nothing for it to steer; revisit with uploads, whose photos will come in any shape.

## Change (2026-12-08): uploaded photos (spec 07)

- **`src`** is now `/media/<uuid>` (lowercase canonical UUID; `MEDIA_SRC_PATTERN`), an upload served by the app's authenticated media route. The old `/recipe-photos/<file>` form (`LEGACY_PHOTO_SRC_PATTERN`) still validates, so stored data and pending changes written before uploads keep validating (no pack version bump, no migration), but it is **inert**: `readRenderablePhoto` / `coverPhoto` ignore it, and no write may introduce one (`legacy_photo`, spec 07 D9). `PHOTO_SRC_PATTERN` is the union.
- **Who sets it, now enforced:** the agent rule the 2026-12-07 note deferred exists. An agent write (create, update, staged or not) whose photo values differ from the stored ones is rejected with `VALIDATION_FAILED` `photo_dashboard_managed` at the photo's pointer (`assertAgentLeavesPhotos`, pack-agnostic: any `{src, alt}` object at any top-level key). A user write may only reference an upload of the same user that is ready and unattached or already on this record (`unknown_media` otherwise); ownership is checked in the domain inside the write's transaction (`syncMediaRefs`). The recipes `photo` description and skill bullet say a write that changes it is rejected.
- **`form.hidden`** stays in the contract, but Recipes no longer hide the photo: it has its own section, `{ title: "Photo", fields: ["data.photo"] }` (not essential, so a disclosure in the New sheet). The dashboard recognises a photo field by its JSON Schema shape (`isPhotoNode`), not by name.
- Fixture: the Pad Thai fixture's photo is a `/media/<uuid>` (rendering only; as an upsert it is `unknown_media`). Tests: `packages/packs/test/recipe-photo.test.ts`, `form-layout.test.ts`, `packages/domain/test/cover.test.ts`, `test/services/media-service.test.ts`.

## Addition (2026-12-08): source links and the `link_preview` block (spec 08)

- **Pack contract:** optional `sourceLink: { field, photoField? }` (top-level keys). Lint (rule `identity`): `field` must be a top-level string field; `photoField`, when given, a top-level photo field. Recipes: `{ field: "source_url", photoField: "photo" }`. Nothing else names a pack.
- **Detail block `link_preview`** `{ type, title?, field }`, field type `string`. It renders the stored preview of the record's link (a card with site, title, description and a thumbnail) or a plain link; it never fetches. Recipes: titled "Source", last in the sidebar; the key-value "Source" row is gone (the rating keeps its row).
- **Photo value:** `credit.license` is now optional, and an optional `origin: "source_link"` marks a photo the server took from the record's own link (captioned "Photo from <site>"). Existing photos are unchanged.
- **Recipes skill and descriptions:** `source_url` says the server reads the page for a preview and may add its photo when there is none; `photo` says it may come from that link and agents still never send it.

## Change (2026-12-09): People wording, a memory aid rather than a contact manager

From the owner's review of how the pack reads to a first-time visitor: the copy, the demo cast and the Home heading made friends look like CRM leads ("who is worth a message this week", "Touchpoints", "Follow up: …", clients and renewals in the demo). The behaviour was already humane; the words were not. **No schema key, enum or data change, no migration**: user-facing labels only, plus schema `title`s.

- **Pack:** `displayName` "Relationships" → **"People"** (`type` stays `relationships`). `dashboardLead` "Remember what matters to the people you care about, and keep the small promises you make them." `description` (assistant-facing) "People the user cares about: who they are, what matters to them, times they caught up, and what the user promised them."
- **Schema titles** (`.meta({ title })`, emitted by `z.toJSONSchema`; `fieldLabel` prefers them, so forms and the `Add …` buttons follow): `touchpoints` "Conversations", `follow_ups` "Promises", `relationship_type` "Relationship", `last_contact_date` "Last caught up". Descriptions are unchanged.
- **Signals:** open items lose the "Follow up:" prefix: "{value} · was due {relative}" (amber), "{value} · due {day}", "{value}". The strip's "Last contact on record: {relative}" → "Last noted {relative}, as far as Kibako knows". The card keeps "Last noted {relative}".
- **Collection section** "Follow-ups" → "Things you said you'd do". **Detail:** checklist "Follow-ups" → "Things you said you'd do"; timeline "Touchpoints" → "Conversations", empty text "Nothing noted yet." (so the shortcut reads "Add a conversation"); links block "Contact" → "Ways to reach them". **Form sections:** "Follow-ups" → "Promises", "Touchpoints" → "Conversations" (section ids, and so `?section=` links, follow the titles).
- **Home:** the highlights heading "Worth a look" → "Coming up" (spec 05).
- **Skill:** opens with "You are a memory aid, not a relationship manager. Never suggest who the user should contact, rank people, or comment on how long it has been…"; lists family and friends first and no longer names clients; headings "Promises (follow-ups)", "Noting a catch-up", "Before the user sees someone (a quick reminder)". Examples use a lent book instead of a sales deck. The `client` enum value stays for users who want it.
- **Demo set** (`packages/db/scripts/seed/demo-data.ts`): no `client` records; 9 of 15 people are friends or family (test-enforced: more than half). Marcus and Lukas become friends; sales-style notes ("Decision maker for the 2027 renewal", "Inbound via the website") are gone. The Inbox shows a personal change (Aisha moving to Lisbon) and a gift ticked off for Mum instead of a job-title change and an agent archiving a neighbour.
- **Diffs and the activity feed** use the same titles: `fieldLabels(schema)` (web, `lib/view-utils/schema-form.ts`) maps each top-level key to its label, and the Inbox and History `DiffView` (`labels`) and the activity list (`ActivityPack.fieldLabels`, loaded with `loadFieldLabels`) use it, so a change reads "Promises, last caught up, conversations", not "Follow-ups, last contact date, touchpoints". Without a title the label is still derived from the key.
