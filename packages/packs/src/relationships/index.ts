import { definePack } from "@core/domain";
import { relationshipsSchema } from "./schema.ts";
import { relationshipsSkill } from "./skill.ts";
import { relationshipsView } from "./view.ts";

export const relationshipsPack = definePack({
  type: "relationships",
  version: 2,
  // 2 (2026-12-11): `related` (links between records), optional: stored data needs no change.
  migrations: { 1: (data) => data },
  displayName: "People",
  description:
    "People the user cares about: who they are, what matters to them, times they caught up, and what the user promised them.",
  dashboardLead:
    "Remember what matters to the people you care about, and keep the small promises you make them.",
  icon: "users",
  captureMode: "auto",
  schema: relationshipsSchema,
  identityFields: ["name"],
  titleField: "name",
  skill: relationshipsSkill,
  view: relationshipsView,
  keywordFields: ["dietary_restrictions"],
  fieldHints: {
    name: "The name you use for them.",
    relationship_type: "How you know them.",
    company: "Where they work.",
    role: "Their job title.",
    location: "Where they live.",
    met_at: "Where or how you met.",
    emails: "Their email addresses. Press Enter after each one.",
    phone: "A number to call or text them on.",
    links: "Sites or profiles they shared with you.",
    birthday: "Year first, like 1990-04-12. If you don’t know the year, write --04-12.",
    dietary_restrictions: "What they can’t or won’t eat. Press Enter after each one.",
    interests: "Hobbies and topics they care about. Press Enter after each one.",
    gift_ideas: "Switch on “Purchased” once you have bought one.",
    last_contact_date: "The last time you caught up, if no conversation below says so.",
    touchpoints: "Times you saw or spoke to them, oldest first.",
    follow_ups: "Things you said you would do for them. Tick one off once it is done.",
    notes: "Anything else worth remembering. Markdown works.",
  },
});

export {
  type RelationshipData,
  relationshipsSchema,
  relationshipTypes,
  touchpointChannels,
} from "./schema.ts";
