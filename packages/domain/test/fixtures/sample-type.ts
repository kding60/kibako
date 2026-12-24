import * as z from "zod";
import type { ViewConfig } from "../../src/index.ts";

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
  })
  .strict();

export const sampleView: ViewConfig = {
  collection: {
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
      footer: { right: [{ type: "button", label: "Open", action: { type: "open_url", field: "data.url" } }] },
    },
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

export interface SampleType {
  schema: z.ZodObject;
  view: ViewConfig;
}

export function sampleType(overrides: Partial<SampleType> = {}): SampleType {
  return { schema: sampleSchema, view: sampleView, ...overrides };
}
