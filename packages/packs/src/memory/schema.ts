import { relatedSchema } from "@core/domain";
import { z } from "zod";
import { keyword } from "../shared/keyword.ts";

/** What sort of thing it is. A closed set, so the dashboard can filter and badge it. */
export const memoryKinds = ["fact", "preference", "project", "decision"] as const;

export const memorySchema = z
  .object({
    statement: z
      .string()
      .trim()
      .min(1)
      .max(300)
      .describe(
        'One thing to remember, as a short sentence that makes sense on its own months later, e.g. "Vegetarian, but eats fish", "Chose Postgres over SQLite for the shop site". One fact per record. Used to detect duplicates.',
      )
      .meta({ title: "Memory" }),
    kind: z
      .enum(memoryKinds)
      .default("fact")
      .describe(
        "fact: something true about the user or their life. preference: how they like things done. project: something they are working on. decision: something they settled, so it is not reopened by accident.",
      ),
    details: z
      .string()
      .max(10000)
      .optional()
      .describe(
        "Markdown: background worth having when the topic comes up, e.g. the reasons behind a decision or where a project stands. Omit when the statement says it all.",
      ),
    always_know: z
      .boolean()
      .default(false)
      .describe(
        "Whether assistants are told this at the start of every conversation. Only the user sets it, in the dashboard: leave it out of every write.",
      ),
    tags: z
      .array(keyword(50).min(1))
      .max(10)
      .default([])
      .describe(
        'Short lowercase words the user would search by, e.g. ["home", "boiler"]. Send the full list on update.',
      ),
    related: relatedSchema,
  })
  .strict();

export type MemoryData = z.output<typeof memorySchema>;
