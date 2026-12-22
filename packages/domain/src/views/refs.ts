// Enumerate every FieldRef a ViewConfig uses, with enough context for pack lint (spec 01 §3).
import type {
  CardSpec,
  CollectionSpec,
  DetailBlock,
  FieldRef,
  Renderer,
  SignalContextRule,
  SignalRule,
  ViewConfig,
  ViewElement,
} from "./schema.ts";

/** The JSON type a view use requires of its field (checked by pack lint, spec 01 §3 rule 4). */
export type FieldExpectation =
  | "string"
  | "number"
  | "array"
  | "string_array"
  | "string_or_string_array"
  /** An object with string `src` and `alt` (a photo value, `views/photo.ts`). */
  | "photo";

export type ItemKeyRole =
  | "label_key"
  | "checked_key"
  | "quantity_key"
  | "unit_key"
  | "date_key"
  | "title_key"
  | "body_key"
  | "where_key"
  | "due_key"
  | "done_key"
  | "url_key"
  | "note_key";

export interface FieldRefUse {
  ref: FieldRef;
  /** JSON Pointer of the referencing property inside the ViewConfig. */
  at: string;
  /** Keys read from each array element of the referenced field (checklist / timeline blocks). */
  itemKeys: Array<{ role: ItemKeyRole; key: string }>;
  /** A `patch_field` toggle targets this field: it must be a boolean. */
  toggle: boolean;
  /** A scalable checklist: needs a `quantity_key`. */
  scalable: boolean;
  /** Type the referenced field must have, if the use constrains it. */
  expects?: FieldExpectation;
}

const RENDERER_EXPECTS: Partial<Record<Renderer, FieldExpectation>> = {
  number: "number",
  currency: "number",
  duration: "number",
  rating: "number",
  date: "string",
};

function byRenderer(renderer: Renderer | undefined): Partial<FieldRefUse> {
  const expects = renderer === undefined ? undefined : RENDERER_EXPECTS[renderer];
  return expects === undefined ? {} : { expects };
}

function use(ref: FieldRef, at: string, extra: Partial<FieldRefUse> = {}): FieldRefUse {
  return { ref, at, itemKeys: [], toggle: false, scalable: false, ...extra };
}

function ruleRefs(rules: readonly (SignalRule | SignalContextRule)[], at: string, out: FieldRefUse[]): void {
  rules.forEach((rule, j) => {
    const p = `${at}/${j}`;
    switch (rule.when) {
      case "created_within":
        break;
      case "upcoming":
      case "older_than":
        out.push(use(rule.field, `${p}/field`, { expects: "string" }));
        break;
      case "at_least":
        out.push(use(rule.field, `${p}/field`, { expects: "number" }));
        break;
      case "present":
      case "equals":
        out.push(use(rule.field, `${p}/field`));
        break;
      case "count_at_least":
        out.push(
          use(rule.field, `${p}/field`, {
            expects: "array",
            itemKeys: rule.where ? [{ role: "where_key", key: rule.where.key }] : [],
          }),
        );
        break;
      case "latest_date":
        rule.sources.forEach((source, k) => {
          out.push(
            use(
              source.field,
              `${p}/sources/${k}/field`,
              source.key === undefined
                ? { expects: "string" }
                : { expects: "array", itemKeys: [{ role: "date_key", key: source.key }] },
            ),
          );
        });
        break;
      case "open_item": {
        const itemKeys: FieldRefUse["itemKeys"] = [{ role: "label_key", key: rule.label_key }];
        if (rule.date_key !== undefined) itemKeys.push({ role: "date_key", key: rule.date_key });
        if (rule.done_key !== undefined) itemKeys.push({ role: "done_key", key: rule.done_key });
        out.push(use(rule.field, `${p}/field`, { expects: "array", itemKeys }));
        break;
      }
    }
    if (rule.labels_by) out.push(use(rule.labels_by.field, `${p}/labels_by/field`, { expects: "string" }));
    if ("context" in rule && rule.context) ruleRefs(rule.context, `${p}/context`, out);
  });
}

function elementRefs(elements: ViewElement[] | undefined, at: string, out: FieldRefUse[]): void {
  elements?.forEach((el, i) => {
    const p = `${at}/${i}`;
    switch (el.type) {
      case "badge_list":
        out.push(use(el.field, `${p}/field`, { expects: "string_or_string_array" }));
        break;
      case "metric_row":
        el.metrics.forEach((m, j) => {
          out.push(use(m.field, `${p}/metrics/${j}/field`, byRenderer(m.renderer)));
        });
        break;
      case "field":
        out.push(use(el.display.field, `${p}/display/field`, byRenderer(el.display.renderer)));
        break;
      case "excerpt":
        out.push(use(el.field, `${p}/field`, { expects: "string" }));
        break;
      case "avatar":
        out.push(use(el.field, `${p}/field`, { expects: "string" }));
        if (el.tint_field) out.push(use(el.tint_field, `${p}/tint_field`));
        break;
      case "facts":
        el.items.forEach((item, j) => {
          const fields = Array.isArray(item.field) ? item.field : [item.field];
          // Summed fields must be numbers; a single field follows its renderer.
          const extra = fields.length > 1 ? { expects: "number" as const } : byRenderer(item.renderer);
          fields.forEach((f, k) => {
            out.push(use(f, `${p}/items/${j}/field${Array.isArray(item.field) ? `/${k}` : ""}`, extra));
          });
        });
        break;
      case "signal":
        ruleRefs(el.rules, `${p}/rules`, out);
        break;
      case "button": {
        const action = el.action;
        if (action.type === "open_url") out.push(use(action.field, `${p}/action/field`));
        if (action.type === "patch_field") {
          out.push(use(action.field, `${p}/action/field`, { toggle: "toggle" in action }));
        }
        break;
      }
    }
  });
}

function cardRefs(card: CardSpec | undefined, at: string, out: FieldRefUse[]): void {
  if (!card) return;
  out.push(use(card.header.title, `${at}/header/title`));
  const subtitle = card.header.subtitle;
  if (typeof subtitle === "string") out.push(use(subtitle, `${at}/header/subtitle`));
  else
    subtitle?.fields.forEach((f, i) => {
      out.push(use(f, `${at}/header/subtitle/fields/${i}`));
    });
  if (card.cover) {
    out.push(use(card.cover.field, `${at}/cover/field`, { expects: "string" }));
    if (card.cover.tint_field) out.push(use(card.cover.tint_field, `${at}/cover/tint_field`));
    if (card.cover.label_field) out.push(use(card.cover.label_field, `${at}/cover/label_field`));
    if (card.cover.photo_field) {
      out.push(use(card.cover.photo_field, `${at}/cover/photo_field`, { expects: "photo" }));
    }
    card.cover.icon?.rules?.forEach((rule, i) => {
      out.push(use(rule.field, `${at}/cover/icon/rules/${i}/field`, { expects: "string_or_string_array" }));
    });
  }
  elementRefs(card.header.left, `${at}/header/left`, out);
  elementRefs(card.header.right, `${at}/header/right`, out);
  elementRefs(card.body, `${at}/body`, out);
  elementRefs(card.footer?.left, `${at}/footer/left`, out);
  elementRefs(card.footer?.right, `${at}/footer/right`, out);
}

function blockRefs(blocks: readonly DetailBlock[] | undefined, at: string, out: FieldRefUse[]): void {
  blocks?.forEach((block, i) => {
    const p = `${at}/${i}`;
    switch (block.type) {
      case "key_value":
        block.fields.forEach((f, j) => {
          out.push(use(f.field, `${p}/fields/${j}/field`, byRenderer(f.renderer)));
          if (f.labels_by) {
            out.push(use(f.labels_by.field, `${p}/fields/${j}/labels_by/field`, { expects: "string" }));
          }
        });
        break;
      case "stat_row":
        block.stats.forEach((s, j) => {
          out.push(use(s.field, `${p}/stats/${j}/field`, { expects: "number" }));
        });
        break;
      case "checklist": {
        const itemKeys: FieldRefUse["itemKeys"] = [];
        for (const role of ["label_key", "checked_key", "quantity_key", "unit_key", "due_key"] as const) {
          const key = block[role];
          if (key !== undefined) itemKeys.push({ role, key });
        }
        out.push(
          use(block.field, `${p}/field`, { itemKeys, scalable: block.scalable === true, expects: "array" }),
        );
        if (block.servings_field)
          out.push(use(block.servings_field, `${p}/servings_field`, { expects: "number" }));
        break;
      }
      case "timeline": {
        const itemKeys: FieldRefUse["itemKeys"] = [
          { role: "date_key", key: block.date_key },
          { role: "title_key", key: block.title_key },
        ];
        if (block.body_key !== undefined) itemKeys.push({ role: "body_key", key: block.body_key });
        out.push(use(block.field, `${p}/field`, { itemKeys, expects: "array" }));
        break;
      }
      case "tag_list":
      case "numbered_steps":
        out.push(use(block.field, `${p}/field`, { expects: "string_array" }));
        break;
      case "list": {
        if (block.label_key === undefined) {
          out.push(use(block.field, `${p}/field`, { expects: "string_array" }));
          break;
        }
        const itemKeys: FieldRefUse["itemKeys"] = [{ role: "label_key", key: block.label_key }];
        if (block.note_key !== undefined) itemKeys.push({ role: "note_key", key: block.note_key });
        out.push(use(block.field, `${p}/field`, { expects: "array", itemKeys }));
        break;
      }
      case "markdown":
        out.push(use(block.field, `${p}/field`));
        break;
      case "link_preview":
        out.push(use(block.field, `${p}/field`, { expects: "string" }));
        break;
      case "signals":
        ruleRefs(block.rules, `${p}/rules`, out);
        break;
      case "links":
        block.items.forEach((item, j) => {
          const at = `${p}/items/${j}/field`;
          if (item.url_key !== undefined) {
            const itemKeys: FieldRefUse["itemKeys"] = [{ role: "url_key", key: item.url_key }];
            if (item.label_key !== undefined) itemKeys.push({ role: "label_key", key: item.label_key });
            out.push(use(item.field, at, { expects: "array", itemKeys }));
          } else {
            out.push(use(item.field, at, { expects: "string_or_string_array" }));
          }
        });
        break;
    }
  });
}

/** Every field reference in a collection spec (cards, table, board, timeline, sections, highlights, sort). */
export function collectCollectionUses(collection: CollectionSpec): FieldRefUse[] {
  const out: FieldRefUse[] = [];
  collectionRefs(collection, out);
  return out;
}

function collectionRefs(collection: CollectionSpec, out: FieldRefUse[]): void {
  cardRefs(collection.cards, "/collection/cards", out);
  collection.table?.columns.forEach((c, i) => {
    out.push(use(c.field, `/collection/table/columns/${i}/field`, byRenderer(c.renderer)));
  });
  if (collection.board) {
    out.push(use(collection.board.group_by, "/collection/board/group_by"));
    cardRefs(collection.board.card, "/collection/board/card", out);
  }
  if (collection.timeline) {
    const t = collection.timeline;
    out.push(use(t.date_field, "/collection/timeline/date_field"));
    out.push(use(t.title_field, "/collection/timeline/title_field"));
    if (t.body_field) out.push(use(t.body_field, "/collection/timeline/body_field"));
  }
  if (collection.topics) {
    const { title_field, tags_field } = collection.topics;
    out.push(use(title_field, "/collection/topics/title_field"));
    if (tags_field)
      out.push(use(tags_field, "/collection/topics/tags_field", { expects: "string_or_string_array" }));
  }
  collection.sections?.groups.forEach((g, i) => {
    ruleRefs(g.rules, `/collection/sections/groups/${i}/rules`, out);
  });
  if (collection.highlights) ruleRefs(collection.highlights.rules, "/collection/highlights/rules", out);
  if (collection.filter)
    out.push(use(collection.filter.field, "/collection/filter/field", { expects: "string" }));
  const sortField = collection.sort?.field;
  if (sortField && sortField !== "updated_at" && sortField !== "created_at") {
    out.push(use(sortField, "/collection/sort/field"));
  }
}

/** Every field reference in the view, with context (where, item keys, toggles). */
export function collectFieldRefUses(view: ViewConfig): FieldRefUse[] {
  const out: FieldRefUse[] = [];
  const { collection, detail, preview } = view;
  collectionRefs(collection, out);
  out.push(use(detail.header.title, "/detail/header/title"));
  const subtitle = detail.header.subtitle;
  if (typeof subtitle === "string") out.push(use(subtitle, "/detail/header/subtitle"));
  else {
    subtitle?.fields.forEach((f, i) => {
      out.push(use(f, `/detail/header/subtitle/fields/${i}`));
    });
  }
  detail.header.badges?.forEach((b, i) => {
    out.push(use(b, `/detail/header/badges/${i}`));
  });
  blockRefs(detail.strip, "/detail/strip", out);
  blockRefs(detail.main, "/detail/main", out);
  blockRefs(detail.sidebar, "/detail/sidebar", out);
  cardRefs(preview, "/preview", out);
  view.form?.sections.forEach((section, i) => {
    section.fields.forEach((field, j) => {
      out.push(use(field, `/form/sections/${i}/fields/${j}`));
    });
    if (section.when)
      out.push(use(section.when.field, `/form/sections/${i}/when/field`, { expects: "string" }));
  });
  const variants = view.form?.variants;
  if (variants) {
    out.push(use(variants.field, "/form/variants/field", { expects: "string" }));
    for (const [value, v] of Object.entries(variants.values)) {
      for (const ref of Object.keys(v.labels ?? {}))
        out.push(use(ref, `/form/variants/values/${value}/labels`));
      for (const ref of Object.keys(v.options ?? {})) {
        out.push(use(ref, `/form/variants/values/${value}/options`, { expects: "string" }));
      }
    }
  }
  view.form?.hidden?.forEach((field, i) => {
    out.push(use(field, `/form/hidden/${i}`));
  });
  return out;
}

/** Unique field refs used anywhere in the view, in first-seen order. */
export function collectFieldRefs(view: ViewConfig): FieldRef[] {
  return [...new Set(collectFieldRefUses(view).map((u) => u.ref))];
}
