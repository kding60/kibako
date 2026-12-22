// Realistic, schema-valid records in stored (parsed) form: every default is present, so each fixture is
// both a valid upsert payload and what the database would hold (except the Pad Thai photo, whose upload
// does not exist: as an upsert it is refused as unknown_media, spec 07). Reused by dashboard component tests.
import type { ArticleData } from "./articles/index.ts";
import type { MemoryData } from "./memory/index.ts";
import type { RecipeData } from "./recipes/index.ts";
import type { RelationshipData } from "./relationships/index.ts";
import type { ShelfData } from "./shelf/index.ts";

const sarahJenkins: RelationshipData = {
  name: "Sarah Jenkins",
  relationship_type: "colleague",
  company: "Acme Robotics",
  role: "VP Engineering",
  location: "Lisbon, Portugal",
  met_at: "React Summit 2025",
  emails: ["sarah@acme-robotics.example"],
  phone: "+351 912 345 678",
  links: [{ label: "LinkedIn", url: "https://www.linkedin.com/in/sarah-jenkins-example" }],
  birthday: "1988-04-12",
  dietary_restrictions: ["vegetarian", "no shellfish"],
  interests: ["bouldering", "jazz", "distributed systems"],
  gift_ideas: [
    { idea: "Signed copy of Project Hail Mary", purchased: false },
    { idea: "Chalk bag", purchased: true },
  ],
  last_contact_date: "2026-11-20",
  touchpoints: [
    {
      date: "2025-06-14",
      summary: "Met at React Summit; talked about hiring for her platform team.",
      channel: "event",
    },
    { date: "2026-02-03", summary: "Video call about a possible consulting engagement.", channel: "video" },
    {
      date: "2026-11-20",
      summary: "Lunch; she just got back from a climbing trip in Kalymnos.",
      channel: "in_person",
    },
  ],
  follow_ups: [
    { what: "Send her the platform team article", due: "2026-12-04", done: false, created: "2026-11-20" },
    { what: "Intro her to Dev about the consulting gig", done: false, created: "2026-11-20" },
    { what: "Share the Kalymnos photos", done: true, created: "2026-11-20" },
  ],
  notes: "Prefers async communication. **Ask about** the platform team reorg next time.",
};

const tomOkafor: RelationshipData = {
  name: "Tom Okafor",
  dietary_restrictions: [],
  interests: [],
  emails: [],
  links: [],
  gift_ideas: [],
  touchpoints: [],
  follow_ups: [],
};

const mum: RelationshipData = {
  name: "Mum",
  relationship_type: "family",
  location: "Manchester, UK",
  emails: [],
  links: [],
  birthday: "--09-30",
  dietary_restrictions: ["gluten-free"],
  interests: ["gardening", "crime novels"],
  gift_ideas: [{ idea: "Rose bush for the front garden", purchased: false }],
  last_contact_date: "2026-11-29",
  touchpoints: [
    { date: "2026-11-29", summary: "Sunday call; the greenhouse is finally finished.", channel: "call" },
  ],
  follow_ups: [],
};

const padThai: RecipeData = {
  title: "Weeknight Pad Thai",
  cuisine: "thai",
  tags: ["weeknight", "noodles", "quick"],
  servings: 2,
  prep_time_minutes: 15,
  cook_time_minutes: 10,
  macros: { calories: 610, protein_g: 24, carbs_g: 82, fat_g: 19 },
  ingredients: [
    { item: "rice noodles", quantity: 200, unit: "g" },
    { item: "eggs", quantity: 2 },
    { item: "fish sauce", quantity: 2, unit: "tbsp" },
    { item: "tamarind paste", quantity: 1, unit: "tbsp" },
    { item: "palm sugar", quantity: 1, unit: "tsp", note: "or brown sugar" },
    { item: "roasted peanuts", quantity: 30, unit: "g", note: "roughly chopped" },
    { item: "lime", note: "to serve" },
  ],
  instructions: [
    "Soak the rice noodles in warm water until pliable, then drain.",
    "Whisk the fish sauce, tamarind paste and sugar together.",
    "Scramble the eggs in a hot wok and push them to one side.",
    "Add the noodles and sauce and toss until coated and glossy.",
    "Top with peanuts and serve with lime wedges.",
  ],
  personal_tweaks: "- Double the tamarind if it tastes flat.\n- Works well with tofu instead of eggs.",
  source_url: "https://example.com/recipes/weeknight-pad-thai",
  rating: 4,
  bookmarked: true,
  photo: {
    src: "/media/0b9e5c1a-3f4d-4e8a-9c2b-7d6e5f4a3b21", // an uploaded photo (spec 07); rendering only
    alt: "Pad thai with lime and peanuts",
    credit: {
      author: "A. Photographer",
      license: "CC BY 2.0",
      source_url: "https://commons.wikimedia.org/wiki/File:Example_pad_thai.jpg",
    },
  },
};

const overnightOats: RecipeData = {
  title: "Overnight Oats",
  tags: [],
  ingredients: [
    { item: "rolled oats", quantity: 0.5, unit: "cup" },
    { item: "milk", quantity: 0.5, unit: "cup" },
    { item: "honey", note: "to taste" },
  ],
  instructions: ["Stir everything together in a jar.", "Refrigerate overnight."],
  bookmarked: false,
};

const slowSoftware: ArticleData = {
  title: "The Case for Slow Software",
  url: "https://example.com/essays/slow-software",
  site: "Field Notes",
  author: "Ada Brennan",
  published_date: "2026-10-02",
  category: "technology",
  tags: ["software", "craft"],
  summary:
    "Brennan argues that teams shipping weekly lose the feedback that slower, deliberate releases give them, and that users notice the churn more than the features.",
  key_points: [
    "Frequent releases train users to ignore change notes.",
    "Teams that release monthly report fewer rollbacks in the essay's survey.",
    "Slowness only helps when the extra time goes to talking to users.",
  ],
  quotes: [
    { text: "Most of what we shipped last year, nobody had asked for.", note: "Going on the wall." },
    { text: "A changelog nobody reads is a diary." },
  ],
  notes: "Not sure about the survey numbers. **Bring up** at the Friday retro.",
};

const citiesForWalking: ArticleData = {
  title: "Cities Built for Walking",
  url: "https://example.com/cities-for-walking",
  tags: [],
  key_points: [],
  quotes: [],
};

const piranesi: ShelfData = {
  title: "Piranesi",
  kind: "book",
  creator: "Susanna Clarke",
  year: "2020",
  status: "finished",
  rating: 5,
  thoughts: "Read it on the train to Kyoto. **The ending wrecked me**; lend it to anyone who liked Earthsea.",
  quotes: [
    {
      text: "The Beauty of the House is immeasurable; its Kindness infinite.",
      note: "The whole book in one line.",
    },
  ],
  recommended_by: "Ana",
  with: [],
  other_titles: [],
  format: "print",
  finished_on: "2026-03-14",
  tags: ["fantasy", "mystery"],
  url: "https://example.com/books/piranesi",
};

const outerWilds: ShelfData = {
  title: "Outer Wilds",
  kind: "game",
  status: "on_the_list",
  thoughts: "Sam: play it without a guide.",
  recommended_by: "Sam",
  quotes: [],
  with: [],
  other_titles: [],
  platform: "Switch",
  tags: [],
};

const threeBody: ShelfData = {
  title: "The Three-Body Problem",
  kind: "book",
  creator: "Liu Cixin",
  year: "2008",
  other_titles: ["三体"],
  status: "started",
  quotes: [],
  with: ["book club"],
  series: "Remembrance of Earth's Past",
  series_number: 1,
  format: "audiobook",
  narrator: "Luke Daniels",
  translator: "Ken Liu",
  tags: ["sci-fi"],
};

const theBear: ShelfData = {
  title: "The Bear",
  kind: "show",
  creator: "Christopher Storer",
  year: "2022",
  status: "set_aside",
  rating: 3,
  quotes: [],
  with: [],
  other_titles: [],
  seasons: [{ season: "Season 2", note: "Fishes is the best hour of TV in years." }],
  tags: [],
};

const pastLives: ShelfData = {
  title: "Past Lives",
  kind: "film",
  creator: "Celine Song",
  year: "2023",
  status: "finished",
  rating: 5,
  thoughts: "Quiet and devastating. The bar scene at the end.",
  quotes: [],
  with: ["Jo"],
  other_titles: [],
  where_watched: "the cinema",
  rewatches: [{ on: "2026-02-01", note: "Better the second time, knowing where it goes." }],
  tags: ["romance"],
};

const shortAnswers: MemoryData = {
  statement: "Prefers short answers, with details on request",
  kind: "preference",
  always_know: true,
  tags: [],
};

const shopDatabase: MemoryData = {
  statement: "Chose Postgres over SQLite for the shop site",
  kind: "decision",
  details: "It needs **full-text search**, and two people edit the catalogue at once.",
  always_know: false,
  tags: ["shop site"],
};

export interface PackFixtures {
  relationships: readonly RelationshipData[];
  recipes: readonly RecipeData[];
  articles: readonly ArticleData[];
  shelf: readonly ShelfData[];
  memory: readonly MemoryData[];
}

/** Valid records per pack type. Treat as read-only; structuredClone before mutating. */
export const fixtures: PackFixtures = {
  relationships: [sarahJenkins, tomOkafor, mum],
  recipes: [padThai, overnightOats],
  articles: [slowSoftware, citiesForWalking],
  shelf: [piranesi, outerWilds, pastLives, threeBody, theBear],
  memory: [shortAnswers, shopDatabase],
};
