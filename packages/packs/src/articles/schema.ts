import { relatedSchema } from "@core/domain";
import { z } from "zod";
import { isoDate } from "../shared/dates.ts";
import { keyword } from "../shared/keyword.ts";

/**
 * The subject an article is mostly about (2026-12-11): a short, fixed set so the collection can be
 * narrowed in one tap ("Health", "Money"). Finer topics stay in `tags`.
 */
export const articleCategories = [
  "technology",
  "science",
  "health",
  "money",
  "work",
  "culture",
  "politics",
  "life",
  "other",
] as const;

export const articlesSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1)
      .max(300)
      .describe(
        'The article\'s headline as published, e.g. "The Case for Slow Software". Used to detect duplicates.',
      ),
    url: z
      .url({ protocol: /^https?$/, error: "Use an http:// or https:// URL" })
      .optional()
      .describe(
        "Where the article lives (a real http(s) URL the user gave or you actually read). Omit if unknown; never invent one. The server reads the page for a link preview.",
      ),
    site: z
      .string()
      .trim()
      .max(100)
      .optional()
      .describe('The publication or site as it names itself, e.g. "The Atlantic", "Stratechery".'),
    author: z
      .string()
      .trim()
      .max(200)
      .optional()
      .describe('Who wrote it, as credited, e.g. "Jane Doe" or "Jane Doe and Sam Lee". Omit if not stated.'),
    published_date: isoDate
      .optional()
      .describe("When it was published, YYYY-MM-DD. Only when the source states it."),
    category: z
      .enum(articleCategories)
      .optional()
      .describe(
        "The one subject it is mostly about: technology, science, health (incl. food and medicine), money, work (careers, business, making things), culture (arts, books, language, history), politics (incl. society and policy), life (relationships, time, how to live) or other. Pick the closest; other only when none fits.",
      ),
    tags: z
      .array(keyword(50).min(1))
      .max(10)
      .default([])
      .describe(
        'Short lowercase topics, e.g. ["productivity", "ai", "urbanism"]. Send the full list on update.',
      ),
    summary: z
      .string()
      .trim()
      .max(800)
      .optional()
      .describe(
        "The gist in two or three plain sentences: what the article argues or reports. Only when the user asked for a summary.",
      ),
    key_points: z
      .array(z.string().trim().min(1).max(600))
      .max(30)
      .default([])
      .describe(
        'The points the user wants to keep, one per entry, each a complete sentence in plain words. For a summary: the article\'s main points (usually 3–7). When the user asked for specific points ("what does it say about sleep?"), only those. Never points the article does not make. Send the full list on update.',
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
              .describe(
                "A passage copied word for word from the article, without surrounding quotation marks.",
              ),
            note: z
              .string()
              .trim()
              .max(500)
              .optional()
              .describe("Why the user kept it, in their words, if they said."),
          })
          .strict(),
      )
      .max(50)
      .default([])
      .describe(
        "Exact passages the user asked to keep. Only verbatim text you actually read in the article; paraphrases go in key_points. Send the full list on update.",
      ),
    notes: z
      .string()
      .max(20000)
      .optional()
      .describe(
        'Markdown: the user\'s own thoughts, in their words: why they kept it, what they will do with it, where they disagree ("try no meetings before 1pm"). Never your summary.',
      ),
    related: relatedSchema,
  })
  .strict();

export type ArticleData = z.output<typeof articlesSchema>;
