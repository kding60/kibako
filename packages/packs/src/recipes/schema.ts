import { photoValueSchema, relatedSchema } from "@core/domain";
import { z } from "zod";
import { keyword } from "../shared/keyword.ts";

const nonneg = z.number().nonnegative();

export const recipesSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .describe('Recipe name, e.g. "Pad Thai". Used to detect duplicates.'),
    cuisine: keyword(100).optional().describe('Cuisine, lowercase, e.g. "thai", "italian".'),
    tags: z
      .array(keyword(50).min(1))
      .max(30)
      .default([])
      .describe(
        'Short lowercase labels, e.g. ["vegetarian", "weeknight", "one-pot"]. Send the full list on update.',
      ),
    servings: z
      .number()
      .int()
      .positive()
      .max(100)
      .optional()
      .describe("Number of servings the quantities make."),
    prep_time_minutes: z
      .number()
      .int()
      .nonnegative()
      .max(10000)
      .optional()
      .describe("Hands-on prep time in minutes."),
    cook_time_minutes: z
      .number()
      .int()
      .nonnegative()
      .max(10000)
      .optional()
      .describe("Cooking time in minutes."),
    macros: z
      .object({
        calories: nonneg.optional().describe("kcal per serving."),
        protein_g: nonneg.optional().describe("Grams of protein per serving."),
        carbs_g: nonneg.optional().describe("Grams of carbohydrate per serving."),
        fat_g: nonneg.optional().describe("Grams of fat per serving."),
      })
      .strict()
      .optional()
      .describe("Nutrition per serving. Only include values the user or the source gave; never estimate."),
    ingredients: z
      .array(
        z
          .object({
            item: z.string().min(1).max(200).describe('Ingredient name, e.g. "rice noodles".'),
            quantity: z
              .number()
              .positive()
              .optional()
              .describe(
                'Numeric amount; convert fractions to decimals ("1 1/2" → 1.5). Omit for "to taste".',
              ),
            unit: z
              .string()
              .max(30)
              .optional()
              .describe(
                "Normalized unit: g, kg, ml, l, tsp, tbsp, cup, oz, lb, clove, piece, pinch. Omit for countable items.",
              ),
            note: z
              .string()
              .max(200)
              .optional()
              .describe('Preparation or substitution note, e.g. "finely chopped", "to taste".'),
          })
          .strict(),
      )
      .min(1)
      .max(200)
      .describe("Ingredients in the order they are used. Required: at least one."),
    instructions: z
      .array(z.string().min(1).max(2000))
      .min(1)
      .max(200)
      .describe("Steps in order, one action per entry, without leading numbers. Required: at least one."),
    personal_tweaks: z
      .string()
      .max(20000)
      .optional()
      .describe(
        'Markdown: the user\'s own modifications and lessons ("use half the sugar"). Never rewrite the steps for these.',
      ),
    source_url: z
      .url({ protocol: /^https?$/, error: "Use an http:// or https:// URL" })
      .optional()
      .describe(
        "Where the recipe came from (a real http(s) URL). Omit if unknown. The server reads the page for a link preview and, when the recipe has no photo, may add the page's own photo.",
      ),
    rating: z
      .number()
      .int()
      .min(1)
      .max(5)
      .optional()
      .describe("The user's rating 1–5. Only set when the user gives one."),
    bookmarked: z
      .boolean()
      .default(false)
      .describe("True when the user wants to keep it handy / cook it soon."),
    photo: photoValueSchema
      .optional()
      .describe(
        "A photo the user uploaded in the dashboard, or one the server took from source_url (src /media/<id>). Never set, change or remove it: assistants cannot upload photos, and a write that changes it is rejected. Leave it out of every write: an update without it keeps the photo.",
      ),
    related: relatedSchema,
  })
  .strict();

export type RecipeData = z.output<typeof recipesSchema>;
