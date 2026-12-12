import { z } from "zod";
import { type PackDefinition, relatedSchema, type ViewConfig } from "../../src/index.ts";

export const sampleSchema = z
  .object({
    title: z.string().trim().min(1).max(100),
    tags: z.array(z.string().min(1)).max(5).default([]),
    done: z.boolean().default(false),
    rating: z.number().int().min(1).max(5).optional(),
    url: z.url().optional(),
    macros: z.object({ calories: z.number().nonnegative().optional() }).strict().optional(),
    ingredients: z
      .array(
        z
          .object({
            item: z.string().min(1),
            quantity: z.number().positive().optional(),
            unit: z.string().optional(),
            have: z.boolean().default(false),
          })
          .strict(),
      )
      .max(30)
      .default([]),
    events: z
      .array(z.object({ date: z.string(), summary: z.string(), channel: z.string().optional() }).strict())
      .default([]),
    notes: z.string().optional(),
    related: relatedSchema,
  })
  .strict();

export const sampleView: ViewConfig = {
  collection: {
    default_layout: "cards",
    cards: {
      type: "card",
      header: {
        title: "data.title",
        right: [
          {
            type: "button",
            icon: "check",
            action: { type: "patch_field", field: "data.done", toggle: true },
          },
        ],
      },
      body: [
        { type: "badge_list", field: "data.tags", max: 3 },
        { type: "metric_row", metrics: [{ label: "Calories", field: "data.macros.calories", unit: "kcal" }] },
      ],
      footer: { right: [{ type: "button", label: "Open", action: { type: "open_detail" } }] },
    },
    table: {
      columns: [
        { field: "data.title", sortable: true },
        { field: "data.rating", renderer: "rating" },
      ],
    },
    sort: { field: "data.title", dir: "asc" },
  },
  detail: {
    header: { title: "data.title", badges: ["data.tags"] },
    layout: "two_column",
    main: [
      { type: "timeline", field: "data.events", date_key: "date", title_key: "summary", body_key: "channel" },
      { type: "markdown", title: "Notes", field: "data.notes" },
    ],
    sidebar: [
      {
        type: "checklist",
        field: "data.ingredients",
        label_key: "item",
        checked_key: "have",
        scalable: true,
        quantity_key: "quantity",
        unit_key: "unit",
      },
      { type: "key_value", fields: [{ field: "data.url", renderer: "link" }] },
    ],
  },
};

export function samplePack(overrides: Partial<PackDefinition> = {}): PackDefinition {
  return {
    type: "sample",
    version: 1,
    displayName: "Sample",
    description: "A pack used by domain tests.",
    icon: "box",
    captureMode: "auto",
    schema: sampleSchema,
    identityFields: ["title"],
    titleField: "title",
    skill: "# Sample\nCapture samples.",
    view: sampleView,
    ...overrides,
  };
}
