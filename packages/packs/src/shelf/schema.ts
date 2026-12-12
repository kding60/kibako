import { relatedSchema } from "@core/domain";
import { z } from "zod";
import { isoDate } from "../shared/dates.ts";
import { keyword } from "../shared/keyword.ts";

/** What it is. A closed set, so the dashboard can group and badge it. */
export const shelfKinds = ["book", "film", "show", "game"] as const;

/**
 * Where it stands for the user. "finished" is the default: most records are a reaction to something
 * they read, watched or played. Values read as words when shown ("on the list", "set aside").
 */
export const shelfStatuses = ["on_the_list", "started", "finished", "set_aside"] as const;

/** Fields that belong to one kind; sending one for another kind is refused, never dropped. */
export const shelfKindFields = {
  series: "book",
  series_number: "book",
  format: "book",
  narrator: "book",
  translator: "book",
  where_watched: "film",
  rewatches: "film",
  seasons: "show",
  platform: "game",
} as const satisfies Record<string, (typeof shelfKinds)[number]>;

const kindNames = { book: "books", film: "films", show: "shows", game: "games" } as const;

export const shelfSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1)
      .max(300)
      .describe(
        'The title as published, e.g. "Piranesi", "Past Lives", "The Bear", "Outer Wilds". Used with kind to detect duplicates.',
      ),
    kind: z
      .enum(shelfKinds)
      .describe("book, film, show (a TV or web series) or game. Used with title to detect duplicates."),
    creator: z
      .string()
      .trim()
      .max(200)
      .optional()
      .describe(
        'Who made it, as credited: the author, director, showrunner or studio, e.g. "Susanna Clarke", "Celine Song". Omit if unsure.',
      ),
    year: z
      .string()
      .regex(/^\d{4}$/, "Use a four-digit year, e.g. 2020")
      .optional()
      .describe(
        'Four digits, e.g. "2020": the year this version came out (a remake has its own year). A show: the year it first aired. A book: first published in its original language. Omit if unsure.',
      ),
    other_titles: z
      .array(z.string().trim().min(1).max(300))
      .max(5)
      .default([])
      .describe(
        'Other names it goes by, e.g. an original-language or regional title ("Sen to Chihiro no Kamikakushi"). Send the full list on update.',
      ),
    status: z
      .enum(shelfStatuses)
      .default("finished")
      .describe(
        "on_the_list: the user wants to read, watch or play it. started: in the middle of it. finished: done. set_aside: stopped without finishing.",
      ),
    rating: z
      .number()
      .int()
      .min(1)
      .max(5)
      .optional()
      .describe(
        "1–5, only when the user gives a rating or asks you to set one. Never infer it from their tone.",
      ),
    thoughts: z
      .string()
      .max(20000)
      .optional()
      .describe(
        'Markdown: what the user thought, in their words ("the ending wrecked me", "skip the middle season"). For something on the list: why they want to, or what they were told about it. Never a plot summary or your own review.',
      ),
    quotes: z
      .array(
        z
          .object({
            text: z
              .string()
              .trim()
              .min(1)
              .max(2000)
              .describe("A line kept word for word, without surrounding quotation marks."),
            note: z
              .string()
              .trim()
              .max(500)
              .optional()
              .describe("Why the user kept it, in their words, if they said."),
          })
          .strict(),
      )
      .max(30)
      .default([])
      .describe(
        "Lines the user wants to keep, word for word: only text the user gave you or that you read in the work itself. Send the full list on update.",
      ),
    recommended_by: z
      .string()
      .trim()
      .max(100)
      .optional()
      .describe(
        'Who suggested it, as the user names them, e.g. "Sam", "Mum", "a podcast". Omit if nobody did.',
      ),
    with: z
      .array(z.string().trim().min(1).max(100))
      .max(10)
      .default([])
      .describe(
        'Who the user read, watched or played it with, as they name them, e.g. ["Sam"], ["book club"]. Send the full list on update.',
      ),
    series: z
      .string()
      .trim()
      .max(200)
      .optional()
      .describe('Books only: the series it belongs to, e.g. "The Expanse". Omit for a standalone.'),
    series_number: z
      .number()
      .positive()
      .max(1000)
      .optional()
      .describe("Books only: its place in the series, e.g. 2, or 2.5 for a novella between books."),
    format: z
      .enum(["print", "ebook", "audiobook"])
      .optional()
      .describe("Books only: how the user read it, only when they say."),
    narrator: z
      .string()
      .trim()
      .max(200)
      .optional()
      .describe("Books only: who read the audiobook, when the user mentions it."),
    translator: z
      .string()
      .trim()
      .max(200)
      .optional()
      .describe("Books only: who translated the edition the user read, when they mention it."),
    where_watched: z
      .string()
      .trim()
      .max(100)
      .optional()
      .describe('Films only: where the user saw it, e.g. "the cinema", "Netflix", "on a plane".'),
    rewatches: z
      .array(
        z
          .object({
            on: isoDate.describe("When the user watched it again, YYYY-MM-DD."),
            note: z
              .string()
              .trim()
              .min(1)
              .max(500)
              .describe('What it was like this time, in their words, e.g. "Better the second time".'),
          })
          .strict(),
      )
      .max(50)
      .optional()
      .describe(
        "Films only: each time the user watched it again, with a line on how it felt. Append; send the full list on update.",
      ),
    seasons: z
      .array(
        z
          .object({
            season: z
              .string()
              .trim()
              .min(1)
              .max(40)
              .describe('Which season, as the user names it, e.g. "Season 2", "Part 1".'),
            note: z
              .string()
              .trim()
              .min(1)
              .max(1000)
              .describe(
                'What the user thought of that season, in their words, e.g. "Dragged in the middle".',
              ),
          })
          .strict(),
      )
      .max(40)
      .optional()
      .describe(
        "Shows only: the user's thoughts on particular seasons, when they give them. Send the full list on update.",
      ),
    platform: z
      .string()
      .trim()
      .max(100)
      .optional()
      .describe('Games only: what the user played it on, e.g. "Switch", "PC", "PS5".'),
    finished_on: isoDate
      .optional()
      .describe("When the user finished it, YYYY-MM-DD, only when they say. Omit if unknown."),
    tags: z
      .array(keyword(50).min(1))
      .max(10)
      .default([])
      .describe(
        'Short lowercase descriptors the user would search by, e.g. ["sci-fi", "cosy", "slow burn"]. Send the full list on update.',
      ),
    url: z
      .url({ protocol: /^https?$/, error: "Use an http:// or https:// URL" })
      .optional()
      .describe(
        "A page about it (publisher, store, film or game page) that the user gave or you actually read. Omit if unknown; never invent one. The dashboard shows a preview of that page.",
      ),
    related: relatedSchema,
  })
  .strict()
  .superRefine((data, ctx) => {
    for (const [field, kind] of Object.entries(shelfKindFields)) {
      const value = data[field as keyof typeof data];
      const empty = value === undefined || (Array.isArray(value) && value.length === 0);
      if (empty || data.kind === kind) continue;
      ctx.addIssue({
        code: "custom",
        path: [field],
        message: `${field} is only for ${kindNames[kind]}; this is a ${data.kind}. Send "${field}": null to remove it, or keep kind "${kind}".`,
        params: { people_message: `Only ${kindNames[kind]} have this. Clear it, or change the kind back.` },
      });
    }
  });

export type ShelfData = z.output<typeof shelfSchema>;
