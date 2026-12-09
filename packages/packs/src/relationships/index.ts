import { definePack } from "@core/domain";
import { relationshipsSchema } from "./schema.ts";
import { relationshipsSkill } from "./skill.ts";
import { relationshipsView } from "./view.ts";

export const relationshipsPack = definePack({
  type: "relationships",
  version: 1,
  displayName: "Relationships",
  description:
    "People the user knows: who they are, what matters to them, every touchpoint, and the user's open follow-ups.",
  dashboardLead: "The people in your life: who they are, what they told you, and what you said you would do.",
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
    links: "Profiles or sites they shared with you, like LinkedIn.",
    birthday: "Year first, like 1990-04-12. If you don’t know the year, write --04-12.",
    dietary_restrictions: "What they can’t or won’t eat. Press Enter after each one.",
    interests: "Hobbies and topics they care about. Press Enter after each one.",
    gift_ideas: "Switch on “Purchased” once you have bought one.",
    last_contact_date: "The last time you were in touch, if no touchpoint below says so.",
    touchpoints: "Each conversation or meeting, oldest first.",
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
