import { definePack } from "@core/domain";
import { memorySchema } from "./schema.ts";
import { memorySkill } from "./skill.ts";
import { memoryView } from "./view.ts";

export const memoryPack = definePack({
  type: "memory",
  version: 1,
  displayName: "Memory",
  description:
    "What the user wants any assistant to know about them: facts, preferences, projects and decisions that no other pack holds. Read the pinned ones with get_context.",
  dashboardLead: "What your assistants know about you, kept here when you switch between them.",
  icon: "notebook",
  // Saved when the person says "remember this"; anything an assistant volunteers waits for approval.
  captureMode: "explicit",
  schema: memorySchema,
  identityFields: ["statement"],
  titleField: "statement",
  skill: memorySkill,
  view: memoryView,
  keywordFields: ["tags"],
  agentContext: { field: "always_know", kindField: "kind", detailsField: "details" },
  fieldHints: {
    statement: "One thing, in a short sentence, such as “Vegetarian, but eats fish”.",
    kind: "A fact about you, a preference, a project or a decision.",
    details: "Background for when it comes up, such as why you decided it. Markdown works.",
    always_know: "Tell every connected assistant this at the start of each conversation.",
    tags: "Short words you'd search by, such as home or work. Press Enter after each one.",
  },
});

export { type MemoryData, memoryKinds, memorySchema } from "./schema.ts";
