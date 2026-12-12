import { relatedSchema } from "@core/domain";
import { z } from "zod";
import { isoDate, isoDateOrMonthDay } from "../shared/dates.ts";
import { keyword } from "../shared/keyword.ts";

export const relationshipTypes = [
  "friend",
  "family",
  "colleague",
  "client",
  "mentor",
  "acquaintance",
  "partner",
  "other",
] as const;

export const touchpointChannels = [
  "in_person",
  "call",
  "video",
  "message",
  "email",
  "event",
  "other",
] as const;

export const relationshipsSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .describe(
        'Full name as the user refers to the person, e.g. "Sarah Jenkins". Used to detect duplicates.',
      ),
    relationship_type: z
      .enum(relationshipTypes)
      .optional()
      .describe('How the user knows this person. Use "other" rather than guessing.')
      .meta({ title: "Relationship" }),
    company: z.string().max(200).optional().describe("Current employer or organisation."),
    role: z.string().max(200).optional().describe('Job title or role, e.g. "VP Engineering".'),
    location: z
      .string()
      .max(200)
      .optional()
      .describe('City / region where they live, e.g. "Lisbon, Portugal".'),
    met_at: z
      .string()
      .max(300)
      .optional()
      .describe('Where or how the user met them, e.g. "React Summit 2025" or "Intro via Tom".'),
    emails: z
      .array(
        z
          .string()
          .trim()
          .toLowerCase()
          .max(254)
          .regex(z.regexes.email, "Use an email address like name@example.com"),
      )
      .max(20)
      .default([])
      .describe(
        "Email addresses, only as the user gave them (or as they appear in the user's own mail for this person). Send the full list on update.",
      ),
    phone: z
      .string()
      .trim()
      .min(1)
      .max(40)
      .optional()
      .describe('Phone number as the user gave it, e.g. "+351 912 345 678".'),
    links: z
      .array(
        z
          .object({
            label: z
              .string()
              .trim()
              .min(1)
              .max(60)
              .describe('What the link is, e.g. "LinkedIn" or "Website".'),
            url: z
              .url({ protocol: /^https?$/, error: "Use an http:// or https:// URL" })
              .max(2000)
              .describe("The http(s) URL the user gave."),
          })
          .strict(),
      )
      .max(20)
      .default([])
      .describe(
        "Profile or personal links the user shared. Never look them up yourself. Send the full list on update.",
      ),
    birthday: isoDateOrMonthDay
      .optional()
      .describe('Birthday as YYYY-MM-DD, or --MM-DD when the year is unknown (e.g. "--04-12").'),
    dietary_restrictions: z
      .array(keyword(100).min(1))
      .max(50)
      .default([])
      .describe(
        'Dietary needs, short lowercase labels, e.g. ["vegetarian", "no shellfish"]. Arrays are replaced on update: send the full list.',
      ),
    interests: z
      .array(z.string().min(1).max(100))
      .max(100)
      .default([])
      .describe(
        'Hobbies and topics they care about, short labels, e.g. ["bouldering", "jazz"]. Send the full list on update.',
      ),
    gift_ideas: z
      .array(
        z
          .object({
            idea: z
              .string()
              .min(1)
              .max(300)
              .describe('The gift idea, e.g. "Signed copy of Project Hail Mary".'),
            purchased: z.boolean().default(false).describe("True once the user has bought or given it."),
          })
          .strict(),
      )
      .max(100)
      .default([])
      .describe("Gift ideas for this person. Send the full list (existing + new) on update."),
    last_contact_date: isoDate
      .optional()
      .meta({ title: "Last caught up" })
      .describe(
        "Date (YYYY-MM-DD) of the most recent contact the user mentioned but you are not logging as a touchpoint. The dashboard shows the later of this and the newest touchpoint, so there is no need to update it when you add a touchpoint. Overwriting an existing value is staged for review.",
      ),
    touchpoints: z
      .array(
        z
          .object({
            date: isoDate.describe("Date of the interaction, YYYY-MM-DD."),
            summary: z
              .string()
              .min(1)
              .max(2000)
              .describe("One or two sentences: what happened and anything worth remembering."),
            channel: z.enum(touchpointChannels).optional().describe("How the interaction happened."),
          })
          .strict(),
      )
      .max(1000)
      .default([])
      .describe(
        "Log of interactions, oldest first. To add one, send the existing touchpoints plus the new one (append-only updates apply immediately).",
      )
      .meta({ title: "Conversations" }),
    follow_ups: z
      .array(
        z
          .object({
            what: z
              .string()
              .trim()
              .min(1)
              .max(300)
              .describe(
                'What the user said they would do, short and starting with a verb, e.g. "Intro her to Dev".',
              ),
            due: isoDate.optional().describe("Due date, YYYY-MM-DD, only when the user gave one."),
            done: z
              .boolean()
              .default(false)
              .describe(
                "True once it is done. Changing an existing item (like marking it done) is staged for review.",
              ),
            created: isoDate.optional().describe("Date (YYYY-MM-DD) the user committed to it."),
          })
          .strict(),
      )
      .max(200)
      .default([])
      .describe(
        "Open loops: things the user said they would do for or with this person. To add one, send the existing follow-ups plus the new one (append-only updates apply immediately).",
      )
      .meta({ title: "Promises" }),
    notes: z
      .string()
      .max(20000)
      .optional()
      .describe("Short markdown notes for durable context that fits no other field. Keep it concise."),
    related: relatedSchema,
  })
  .strict();

export type RelationshipData = z.output<typeof relationshipsSchema>;
