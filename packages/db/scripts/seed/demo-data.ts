/**
 * Demo dataset for `pnpm db:seed`. Plain JSON written through the real services, so every record
 * passes the Validation Gate and gets a genuine revision history. Names are fictional.
 *
 * Steps run in order with a clock that advances `daysLater` from a start point weeks in the past,
 * so the dashboard's activity feed and record histories look like real use over time.
 */
import type { JsonObject } from "@core/domain";
import { recipePhoto } from "./recipe-photos.ts";

export type Who = "agent" | "user";

/** Placeholder for another seeded record's id inside step data; the seeder swaps in the real id. */
export const SEED_REF_PREFIX = "seed-ref:";
export const seedRef = (key: string) => `${SEED_REF_PREFIX}${key}`;

export type SeedStep =
  /** Create a record; `key` names it for later steps. `mode: "suggest"` stages it in the Inbox;
   *  "auto" says the user asked for it (packs that only save when asked). */
  | {
      kind: "create";
      key: string;
      pack: string;
      who: Who;
      data: JsonObject;
      mode?: "suggest" | "auto";
      daysLater: number;
    }
  /** Merge-patch an earlier record. Agent edits that change existing values land in the Inbox. */
  | { kind: "update"; key: string; who: Who; data: JsonObject; daysLater: number }
  /** Archive an earlier record (by an agent: staged in the Inbox). */
  | { kind: "archive"; key: string; who: Who; daysLater: number }
  /** The user approves the pending change an earlier step staged for `key` (Inbox → active). */
  | { kind: "approve"; key: string; daysLater: number };

const sarah: JsonObject = {
  name: "Sarah Jenkins",
  relationship_type: "friend",
  company: "Acme Robotics",
  role: "VP Engineering",
  location: "Lisbon, Portugal",
  met_at: "React Summit 2025",
  emails: ["sarah.jenkins@example.com"],
  birthday: "1988-04-12",
  dietary_restrictions: ["vegetarian", "no shellfish"],
  interests: ["bouldering", "jazz", "distributed systems"],
  gift_ideas: [{ idea: "Signed copy of Project Hail Mary", purchased: false }],
  last_contact_date: "2026-02-03",
  touchpoints: [
    {
      date: "2025-06-14",
      summary: "Met at React Summit; ended up talking about climbing all evening.",
      channel: "event",
    },
    {
      date: "2026-02-03",
      summary: "Video call; she's saving up for a climbing trip to Kalymnos in the autumn.",
      channel: "video",
    },
  ],
  notes: "Would rather go for a long walk than sit in a café. Mad about **Kalymnos**.",
};

const mum: JsonObject = {
  name: "Mum",
  relationship_type: "family",
  location: "Manchester, UK",
  birthday: "--09-30",
  dietary_restrictions: ["gluten-free"],
  interests: ["gardening", "crime novels"],
  gift_ideas: [{ idea: "Rose bush for the front garden", purchased: false }],
  touchpoints: [],
};

const priya: JsonObject = {
  name: "Priya Raman",
  relationship_type: "friend",
  location: "Bristol, UK",
  met_at: "University climbing club",
  birthday: "1990-12-18",
  interests: ["trail running", "ceramics", "sci-fi"],
  gift_ideas: [
    { idea: "Glaze sampler set", purchased: false },
    { idea: "Ultra-light running vest", purchased: false },
  ],
  last_contact_date: "2026-11-08",
  touchpoints: [
    {
      date: "2026-10-12",
      summary: "Ran the Bath half together; she's training for an ultra in spring.",
      channel: "in_person",
    },
    {
      date: "2026-11-08",
      summary: "Call; her daughter Mira has just started school and Priya was nervous about it.",
      channel: "call",
    },
  ],
  follow_ups: [
    // Overdue: promised after the race, never sent.
    { what: "Send her the ultra training plan", due: "2026-12-04", created: "2026-10-12" },
    { what: "Ask how Mira is settling in at school", created: "2026-11-08" },
  ],
};

const marcus: JsonObject = {
  name: "Marcus Lee",
  relationship_type: "friend",
  company: "Northwind Logistics",
  role: "CTO",
  location: "Rotterdam, Netherlands",
  met_at: "Sailing club, when we were teenagers",
  dietary_restrictions: ["halal"],
  interests: ["sailing", "Rust"],
  touchpoints: [
    { date: "2026-09-08", summary: "Video call; he's teaching his son to sail.", channel: "video" },
    {
      date: "2026-11-04",
      summary: "His 40th in Rotterdam; a boat trip round the harbour with the old crew.",
      channel: "event",
    },
  ],
  last_contact_date: "2026-11-04",
  // Due soon.
  follow_ups: [{ what: "Post him the prints from his 40th", due: "2026-12-11", created: "2026-11-04" }],
  notes: "Still talks about the summer we capsized off Brixham.",
};

const elena: JsonObject = {
  name: "Elena García",
  relationship_type: "mentor",
  role: "Principal Engineer",
  company: "Fernwood Labs",
  location: "Madrid, Spain",
  met_at: "Former manager at Fernwood",
  emails: ["elena.garcia@fernwood.example"],
  interests: ["architecture", "flamenco", "chess"],
  touchpoints: [
    { date: "2026-08-21", summary: "Career chat: staff-engineer path vs. management.", channel: "call" },
  ],
  last_contact_date: "2026-08-21",
};

const tom: JsonObject = {
  name: "Tom Okafor",
  relationship_type: "acquaintance",
  met_at: "Neighbour in 4B; waters our plants when we're away",
};

const jamie: JsonObject = {
  name: "Jamie Chen",
  relationship_type: "friend",
  location: "London, UK",
  interests: ["board games", "natural wine"],
  touchpoints: [
    { date: "2026-07-30", summary: "Board game night; lost badly at Wingspan.", channel: "in_person" },
  ],
  last_contact_date: "2026-07-30",
};

const padThai: JsonObject = {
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
    { item: "garlic chives", quantity: 1, unit: "handful", note: "cut into 4 cm lengths" },
    { item: "lime", note: "to serve" },
  ],
  instructions: [
    "Soak the rice noodles in warm water until pliable, then drain.",
    "Whisk the fish sauce, tamarind paste and sugar together.",
    "Scramble the eggs in a hot wok and push them to one side.",
    "Add the noodles and sauce and toss until coated and glossy.",
    "Toss through the garlic chives, top with peanuts and serve with lime wedges.",
  ],
  source_url: "https://www.seriouseats.com/weeknight-pad-thai-recipe",
  rating: 4,
};

const shakshuka: JsonObject = {
  title: "Shakshuka",
  cuisine: "middle eastern",
  tags: ["brunch", "vegetarian", "one-pan"],
  servings: 2,
  prep_time_minutes: 10,
  cook_time_minutes: 20,
  ingredients: [
    { item: "olive oil", quantity: 2, unit: "tbsp" },
    { item: "onion", quantity: 1, note: "sliced" },
    { item: "red pepper", quantity: 1, note: "sliced" },
    { item: "garlic", quantity: 3, unit: "cloves" },
    { item: "ground cumin", quantity: 1, unit: "tsp" },
    { item: "smoked paprika", quantity: 1, unit: "tsp" },
    { item: "chopped tomatoes", quantity: 400, unit: "g" },
    { item: "eggs", quantity: 4 },
    { item: "feta", quantity: 50, unit: "g", note: "crumbled" },
  ],
  instructions: [
    "Soften the onion and pepper in the oil for 8 minutes.",
    "Add the garlic and spices and cook for 1 minute.",
    "Add the tomatoes and simmer until thick, about 10 minutes.",
    "Make four wells, crack in the eggs, cover and cook until the whites set.",
    "Scatter over the feta and serve with bread.",
  ],
  // Its page declares no preview (an app shell, spec 08 §8): the dashboard shows the plain link.
  source_url: "https://cooking.nytimes.com/recipes/1014721-shakshuka-with-feta",
  rating: 5,
  bookmarked: true,
};

const ragu: JsonObject = {
  title: "Slow-Cooked Beef Ragù",
  cuisine: "italian",
  tags: ["batch cooking", "weekend"],
  servings: 6,
  prep_time_minutes: 30,
  cook_time_minutes: 210,
  macros: { calories: 540, protein_g: 38, carbs_g: 12, fat_g: 36 },
  ingredients: [
    { item: "beef shin", quantity: 1, unit: "kg" },
    { item: "pancetta", quantity: 150, unit: "g" },
    { item: "onion", quantity: 1 },
    { item: "carrot", quantity: 2 },
    { item: "celery", quantity: 2, unit: "sticks" },
    { item: "red wine", quantity: 250, unit: "ml" },
    { item: "passata", quantity: 700, unit: "g" },
    { item: "bay leaves", quantity: 2 },
  ],
  instructions: [
    "Brown the beef in batches and set aside.",
    "Fry the pancetta, then soften the chopped onion, carrot and celery.",
    "Deglaze with the wine and reduce by half.",
    "Return the beef with the passata and bay; cover and cook at 150°C for 3½ hours.",
    "Shred the beef into the sauce and season.",
  ],
  personal_tweaks: "- A parmesan rind in the pot adds depth.\n- Freezes well in 2-portion tubs.",
  rating: 5,
};

const muesli: JsonObject = {
  title: "Muesli with Yoghurt and Berries",
  cuisine: "swiss",
  tags: ["breakfast", "no-cook", "quick"],
  servings: 1,
  prep_time_minutes: 5,
  macros: { calories: 410, protein_g: 19, carbs_g: 52, fat_g: 14 },
  ingredients: [
    { item: "rolled oats", quantity: 40, unit: "g" },
    { item: "mixed nuts and seeds", quantity: 15, unit: "g", note: "roughly chopped" },
    { item: "raisins", quantity: 1, unit: "tbsp" },
    { item: "greek yoghurt", quantity: 150, unit: "g" },
    { item: "mixed berries", quantity: 80, unit: "g", note: "raspberries, blackberries, a strawberry" },
    { item: "honey", quantity: 1, unit: "tsp", note: "to taste" },
  ],
  instructions: [
    "Mix the oats, nuts, seeds and raisins.",
    "Spoon the yoghurt into one side of a bowl and the muesli beside it.",
    "Top with the berries and a trickle of honey.",
  ],
};

const pho: JsonObject = {
  title: "Beef Pho",
  cuisine: "vietnamese",
  tags: ["soup", "weekend", "batch cooking"],
  servings: 4,
  prep_time_minutes: 20,
  cook_time_minutes: 180,
  macros: { calories: 480, protein_g: 36, carbs_g: 55, fat_g: 11 },
  ingredients: [
    { item: "beef bones", quantity: 1.5, unit: "kg", note: "marrow and knuckle" },
    { item: "beef brisket", quantity: 500, unit: "g", note: "in one piece" },
    { item: "beef sirloin", quantity: 200, unit: "g", note: "sliced paper-thin" },
    { item: "onion", quantity: 1, note: "halved" },
    { item: "ginger", quantity: 1, unit: "thumb", note: "halved lengthways" },
    { item: "star anise", quantity: 4 },
    { item: "cinnamon stick", quantity: 1 },
    { item: "fish sauce", quantity: 3, unit: "tbsp" },
    { item: "flat rice noodles", quantity: 400, unit: "g" },
    { item: "coriander, spring onion, red chilli and lime", note: "to serve" },
  ],
  instructions: [
    "Char the onion and ginger in a dry pan until blackened in places.",
    "Blanch the bones for 5 minutes, drain and rinse, then cover with 4 litres of fresh water.",
    "Add the brisket, charred onion and ginger and the toasted spices; simmer gently for 3 hours, skimming.",
    "Lift out the brisket and slice it; strain the broth and season with fish sauce.",
    "Cook the noodles, divide between bowls with the brisket and the raw sirloin, and ladle over the boiling broth.",
    "Serve with coriander, spring onion, chilli and lime.",
  ],
  personal_tweaks: "- Freeze the broth in 1-litre tubs: a weeknight pho takes 10 minutes.",
  rating: 4,
  bookmarked: true,
};

const paella: JsonObject = {
  title: "Paella Valenciana",
  cuisine: "spanish",
  tags: ["weekend", "one-pan", "crowd-pleaser"],
  servings: 6,
  prep_time_minutes: 20,
  cook_time_minutes: 50,
  ingredients: [
    { item: "olive oil", quantity: 4, unit: "tbsp" },
    { item: "chicken thighs", quantity: 600, unit: "g", note: "bone-in, chopped into pieces" },
    { item: "rabbit", quantity: 400, unit: "g", note: "jointed, or more chicken" },
    { item: "flat green beans", quantity: 200, unit: "g", note: "in 4 cm lengths" },
    { item: "butter beans", quantity: 200, unit: "g", note: "cooked" },
    { item: "tomatoes", quantity: 2, note: "grated" },
    { item: "sweet paprika", quantity: 1, unit: "tsp" },
    { item: "saffron", note: "a pinch" },
    { item: "bomba rice", quantity: 400, unit: "g" },
    { item: "chicken stock", quantity: 1.4, unit: "l", note: "hot" },
    { item: "rosemary", quantity: 1, unit: "sprig" },
  ],
  instructions: [
    "Brown the chicken and rabbit well in the oil in a wide paella pan, about 15 minutes.",
    "Add the green and butter beans for 3 minutes, then the tomato and paprika until jammy.",
    "Pour in the stock with the saffron, bring to the boil and season well.",
    "Scatter the rice evenly and do not stir again; cook for 10 minutes on high, then 8 on low.",
    "Lay the rosemary on top for the last minutes, let the base crackle into socarrat, then rest for 5 minutes.",
  ],
  source_url: "https://www.bbcgoodfood.com/recipes/paella-valenciana",
};

const banana: JsonObject = {
  title: "Banana Bread",
  tags: ["baking"],
  servings: 8,
  ingredients: [
    { item: "ripe bananas", quantity: 3 },
    { item: "butter", quantity: 100, unit: "g", note: "melted" },
    { item: "sugar", quantity: 150, unit: "g" },
    { item: "egg", quantity: 1 },
    { item: "plain flour", quantity: 190, unit: "g" },
    { item: "bicarbonate of soda", quantity: 1, unit: "tsp" },
  ],
  instructions: ["Mash the bananas and mix in everything else.", "Bake at 175°C for 55 minutes."],
};

// More people, so the collection, sections and A–Z index look like a lived-in list.
const dev: JsonObject = {
  name: "Dev Kapoor",
  relationship_type: "colleague",
  company: "Lumen Health",
  role: "Staff Engineer",
  location: "London, UK",
  met_at: "Worked together at Fernwood",
  emails: ["dev.kapoor@lumenhealth.example"],
  interests: ["cycling", "home espresso", "type systems"],
  touchpoints: [
    {
      date: "2026-09-19",
      summary: "Coffee; he's thinking about moving into platform work.",
      channel: "in_person",
    },
  ],
  last_contact_date: "2026-09-19",
};

const grandad: JsonObject = {
  name: "Grandad",
  relationship_type: "family",
  location: "Leeds, UK",
  birthday: "--12-21",
  dietary_restrictions: ["low salt"],
  interests: ["cricket", "crosswords", "brass bands"],
  gift_ideas: [
    { idea: "Large-print crossword book", purchased: false },
    { idea: "Yorkshire CCC scarf", purchased: true },
  ],
  touchpoints: [
    { date: "2026-10-26", summary: "Phoned after his hospital check-up; all clear.", channel: "call" },
    { date: "2026-11-22", summary: "Visited for Sunday lunch; fixed his TV remote.", channel: "in_person" },
  ],
  last_contact_date: "2026-11-22",
  follow_ups: [
    { what: "Take the crossword book round before the 21st", due: "2026-12-20", created: "2026-11-22" },
  ],
};

const aisha: JsonObject = {
  name: "Aisha Bello",
  relationship_type: "friend",
  location: "Berlin, Germany",
  met_at: "Flatmates in Manchester",
  birthday: "1992-12-15",
  dietary_restrictions: ["vegetarian"],
  interests: ["afrobeats", "film photography", "climbing"],
  gift_ideas: [{ idea: "Portra 400 film, 5-pack", purchased: false }],
  touchpoints: [
    {
      date: "2026-06-02",
      summary: "Video call; she started a new job at a design studio.",
      channel: "video",
    },
    {
      date: "2026-11-01",
      summary: "Voice notes about her trip to Lagos for her sister's wedding.",
      channel: "message",
    },
  ],
  last_contact_date: "2026-11-01",
};

const lukas: JsonObject = {
  name: "Lukas Weber",
  relationship_type: "friend",
  location: "Berlin, Germany",
  met_at: "Aisha's flatmate in Berlin",
  links: [{ label: "SoundCloud", url: "https://soundcloud.com/lukas-weber-example" }],
  interests: ["e-bikes", "techno"],
  touchpoints: [
    {
      date: "2026-10-15",
      summary: "Showed me round Berlin by e-bike; ended at a lake in Grunewald.",
      channel: "in_person",
    },
    {
      date: "2026-11-26",
      summary: "Voice notes; he's playing his first proper DJ set in January.",
      channel: "message",
    },
  ],
  last_contact_date: "2026-11-26",
  follow_ups: [
    { what: "Send him the playlist from the bike trip", due: "2026-12-09", created: "2026-11-26" },
    { what: "Send him the photos from Grunewald", due: "2026-11-28", done: true, created: "2026-11-26" },
  ],
};

const hannah: JsonObject = {
  name: "Hannah Moore",
  relationship_type: "friend",
  location: "Bristol, UK",
  met_at: "Book club",
  birthday: "--05-23",
  interests: ["historical fiction", "sea swimming"],
  touchpoints: [
    {
      date: "2026-11-12",
      summary: "Book club: argued about the ending of The Bee Sting.",
      channel: "in_person",
    },
  ],
  last_contact_date: "2026-11-12",
  follow_ups: [{ what: "Lend her Demon Copperhead", created: "2026-11-12" }],
};

const carlos: JsonObject = {
  name: "Carlos Mendes",
  relationship_type: "acquaintance",
  location: "Bristol, UK",
  met_at: "Climbing gym, Tuesday nights",
  interests: ["bouldering"],
};

const nora: JsonObject = {
  name: "Nora Lindqvist",
  relationship_type: "mentor",
  role: "Professor of Computer Science",
  company: "KTH",
  location: "Stockholm, Sweden",
  met_at: "MSc supervisor",
  emails: ["nora.lindqvist@kth.example"],
  interests: ["formal methods", "cross-country skiing"],
  touchpoints: [
    {
      date: "2026-04-18",
      summary: "Long email catching up; she retires next summer and plans to ski every week.",
      channel: "email",
    },
  ],
  last_contact_date: "2026-04-18",
  follow_ups: [{ what: "Send her a card for her retirement", created: "2026-04-18" }],
};

const sam: JsonObject = {
  name: "Sam Rivera",
  relationship_type: "colleague",
  company: "Acme Robotics",
  role: "Engineering Manager",
  location: "Lisbon, Portugal",
  met_at: "Sarah's team",
  emails: ["sam.rivera@acme-robotics.example"],
  dietary_restrictions: ["no pork"],
  interests: ["surfing", "mechanical keyboards"],
  touchpoints: [{ date: "2026-11-18", summary: "Pairing session on the deploy pipeline.", channel: "video" }],
  last_contact_date: "2026-11-18",
  follow_ups: [
    { what: "Review his RFC on canary deploys", due: "2026-11-25", done: true, created: "2026-11-18" },
  ],
};

// More recipes: a spread of cuisines, times and completeness (some without macros or ratings).
const katsu: JsonObject = {
  title: "Pork Katsu Curry",
  cuisine: "japanese",
  tags: ["comfort", "weekend"],
  servings: 4,
  prep_time_minutes: 25,
  cook_time_minutes: 35,
  macros: { calories: 720, protein_g: 42, carbs_g: 88, fat_g: 22 },
  ingredients: [
    { item: "pork loin steaks", quantity: 4, note: "fat trimmed" },
    { item: "panko breadcrumbs", quantity: 100, unit: "g" },
    { item: "eggs", quantity: 2, note: "beaten" },
    { item: "plain flour", quantity: 50, unit: "g" },
    { item: "onion", quantity: 1 },
    { item: "carrot", quantity: 2 },
    { item: "curry powder", quantity: 2, unit: "tbsp" },
    { item: "chicken stock", quantity: 500, unit: "ml" },
    { item: "short-grain rice", quantity: 300, unit: "g" },
    { item: "fukujinzuke", note: "or pickled ginger, to serve" },
  ],
  instructions: [
    "Soften the onion and carrot, stir in the curry powder and a spoon of flour.",
    "Add the stock gradually and simmer for 20 minutes, then blend until smooth.",
    "Bash the pork to 1 cm thick, then dredge in flour, egg and panko.",
    "Shallow-fry for 3–4 minutes a side until golden and cooked through.",
    "Slice and serve on rice with the sauce and the pickles.",
  ],
  rating: 5,
  bookmarked: true,
};

const risotto: JsonObject = {
  title: "Mushroom and Leek Risotto",
  cuisine: "italian",
  tags: ["vegetarian", "weeknight"],
  servings: 2,
  prep_time_minutes: 10,
  cook_time_minutes: 30,
  macros: { calories: 560, protein_g: 16, carbs_g: 78, fat_g: 18 },
  ingredients: [
    { item: "arborio rice", quantity: 180, unit: "g" },
    { item: "chestnut mushrooms", quantity: 250, unit: "g", note: "sliced" },
    { item: "dried porcini", quantity: 10, unit: "g", note: "soaked" },
    { item: "leek", quantity: 1, note: "thinly sliced" },
    { item: "shallot", quantity: 1 },
    { item: "white wine", quantity: 100, unit: "ml" },
    { item: "vegetable stock", quantity: 800, unit: "ml", note: "hot" },
    { item: "parmesan", quantity: 40, unit: "g" },
    { item: "butter", quantity: 20, unit: "g" },
  ],
  instructions: [
    "Fry the mushrooms hard until browned, then set aside.",
    "Soften the leek and shallot in the butter, add the rice and toast for a minute.",
    "Add the wine, then the stock a ladle at a time, stirring, for about 18 minutes.",
    "Stir in the porcini and parmesan; rest for 2 minutes, then top with the mushrooms and thyme.",
  ],
  personal_tweaks: "- Use the porcini soaking water in the stock.\n- A squeeze of lemon at the end lifts it.",
  rating: 4,
};

const chana: JsonObject = {
  title: "Chana Masala",
  cuisine: "indian",
  tags: ["vegan", "batch cooking", "freezer-friendly"],
  servings: 4,
  prep_time_minutes: 10,
  cook_time_minutes: 35,
  ingredients: [
    { item: "chickpeas", quantity: 800, unit: "g", note: "two tins, drained" },
    { item: "onions", quantity: 2, note: "finely chopped" },
    { item: "chopped tomatoes", quantity: 400, unit: "g" },
    { item: "ginger", quantity: 1, unit: "thumb" },
    { item: "garlic", quantity: 4, unit: "cloves" },
    { item: "cumin seeds", quantity: 1, unit: "tsp" },
    { item: "garam masala", quantity: 2, unit: "tsp" },
    { item: "amchur", quantity: 1, unit: "tsp", note: "or lemon juice" },
  ],
  instructions: [
    "Toast the cumin seeds, then cook the onions slowly until deep golden, about 15 minutes.",
    "Add the ginger, garlic and spices for a minute, then the tomatoes.",
    "Simmer with the chickpeas and a splash of water for 15 minutes, crushing a few.",
    "Finish with amchur and coriander.",
  ],
  rating: 4,
};

const greekSalad: JsonObject = {
  title: "Greek Salad",
  cuisine: "greek",
  tags: ["no-cook", "summer", "quick"],
  servings: 2,
  prep_time_minutes: 10,
  ingredients: [
    { item: "tomatoes", quantity: 4, note: "in wedges" },
    { item: "cucumber", quantity: 0.5 },
    { item: "red onion", quantity: 0.5, note: "thinly sliced" },
    { item: "kalamata olives", quantity: 60, unit: "g" },
    { item: "feta", quantity: 150, unit: "g", note: "one slab" },
    { item: "dried oregano", quantity: 1, unit: "tsp" },
    { item: "olive oil", quantity: 3, unit: "tbsp" },
  ],
  instructions: [
    "Toss the vegetables and olives with salt and half the oil.",
    "Lay the feta on top, scatter with oregano and the rest of the oil.",
  ],
  rating: 3,
};

const tacos: JsonObject = {
  title: "Pork Carnitas Tacos",
  cuisine: "mexican",
  tags: ["weekend", "slow-cooked", "crowd-pleaser"],
  servings: 6,
  prep_time_minutes: 20,
  cook_time_minutes: 180,
  macros: { calories: 650, protein_g: 40, carbs_g: 45, fat_g: 33 },
  ingredients: [
    { item: "pork shoulder", quantity: 1.5, unit: "kg", note: "in large chunks" },
    { item: "orange", quantity: 1, note: "juiced" },
    { item: "lime", quantity: 2, note: "juiced" },
    { item: "garlic", quantity: 6, unit: "cloves" },
    { item: "cumin", quantity: 2, unit: "tsp" },
    { item: "dried oregano", quantity: 1, unit: "tsp" },
    { item: "corn tortillas", quantity: 18 },
    { item: "pink pickled onions", note: "to serve" },
  ],
  instructions: [
    "Rub the pork with salt, cumin and oregano.",
    "Braise with the citrus juice, garlic and a little water, covered, at 160°C for 2½ hours.",
    "Shred, then crisp the meat in a hot pan with some of the cooking fat.",
    "Serve in warm tortillas with pickled onions, coriander and salsa.",
  ],
  source_url: "https://www.bonappetit.com/recipe/crispy-pork-carnitas-tacos",
  rating: 5,
};

const pancakes: JsonObject = {
  title: "Banana Blueberry Pancakes",
  cuisine: "american",
  tags: ["brunch", "weekend", "sweet"],
  servings: 4,
  prep_time_minutes: 10,
  cook_time_minutes: 20,
  macros: { calories: 430, protein_g: 12, carbs_g: 66, fat_g: 13 },
  ingredients: [
    { item: "plain flour", quantity: 200, unit: "g" },
    { item: "baking powder", quantity: 2, unit: "tsp" },
    { item: "bicarbonate of soda", quantity: 0.5, unit: "tsp" },
    { item: "caster sugar", quantity: 1, unit: "tbsp" },
    { item: "buttermilk", quantity: 300, unit: "ml" },
    { item: "eggs", quantity: 2 },
    { item: "butter", quantity: 30, unit: "g", note: "melted, plus a little for the pan" },
    { item: "bananas", quantity: 2, note: "sliced" },
    { item: "blueberries", quantity: 150, unit: "g" },
    { item: "icing sugar", note: "to dust" },
    { item: "maple syrup", note: "to serve" },
  ],
  instructions: [
    "Whisk the flour, raising agents, sugar and a pinch of salt in a bowl.",
    "Beat the buttermilk, eggs and melted butter, then fold into the flour until just combined; a few lumps are fine.",
    "Cook ladlefuls in a lightly buttered pan over a medium heat until bubbles burst on top, then flip for a minute more.",
    "Stack, top with the banana and blueberries, dust with icing sugar and serve with a jug of maple syrup.",
  ],
  personal_tweaks:
    "- Rest the batter for 10 minutes and they rise higher.\n- No buttermilk: milk with a spoon of lemon juice.",
  rating: 5,
  bookmarked: true,
};

const kimchiRice: JsonObject = {
  title: "Kimchi Fried Rice",
  cuisine: "korean",
  tags: ["quick", "leftovers"],
  servings: 2,
  prep_time_minutes: 5,
  cook_time_minutes: 10,
  macros: { calories: 520, protein_g: 18, carbs_g: 70, fat_g: 19 },
  ingredients: [
    { item: "cooked rice", quantity: 400, unit: "g", note: "day-old" },
    { item: "kimchi", quantity: 150, unit: "g", note: "chopped, plus a splash of juice" },
    { item: "gochujang", quantity: 1, unit: "tbsp" },
    { item: "spring onions", quantity: 3 },
    { item: "sesame oil", quantity: 1, unit: "tsp" },
    { item: "eggs", quantity: 2, note: "fried, to serve" },
  ],
  instructions: [
    "Fry the kimchi for 2 minutes, then add the rice and gochujang.",
    "Press the rice into the pan and leave it to crisp underneath.",
    "Finish with sesame oil and spring onions; top with a fried egg.",
  ],
  source_url: "https://www.maangchi.com/recipe/kimchi-bokkeumbap",
};

// Articles (2026-12-10): six well-known essays on varied subjects, captured the way the articles skill
// asks. Each was read in full; every quote was checked character for character against the page;
// dates only where the page states them (none for Orwell, whose page gives only "April 1946", or for
// Kelly, whose page is an undated rewrite of a 2008 essay).
const tailEnd: JsonObject = {
  title: "The Tail End",
  url: "https://waitbutwhy.com/2015/12/the-tail-end.html",
  site: "Wait But Why",
  author: "Tim Urban",
  published_date: "2015-12-11",
  category: "life",
  tags: ["life", "relationships", "time"],
  summary:
    "Urban measures his remaining life in activities and events rather than years, and finds that time with the people he loves is not spread evenly across a life. Because so much of it happened in childhood and school years, he may already be near the end of his time with his parents, sisters and old friends. He concludes that where you live and how you set your priorities both matter.",
  key_points: [
    "Instead of measuring a life in units of time, you can measure it in activities or events, such as the winters, books or ocean swims you have left.",
    "Most activities happen at a similar rate each year, but time with the people you love is not spread evenly through life.",
    "By the time he finished high school, Urban estimates he had already used up 93% of his in-person time with his parents.",
    "The same pattern holds for his sisters and his old school friends: only a small fraction of their time together remains.",
    "Living in the same place as the people you love matters; he reckons he has ten times more time left with people in his own city.",
    "Your priorities should be set by you rather than by unconscious inertia, and time with someone you may be in your last 10% with is precious.",
  ],
  quotes: [
    {
      text: "When you look at that reality, you realize that despite not being at the end of your life, you may very well be nearing the end of your time with some of the most important people in your life.",
      note: "The line that made me call my parents.",
    },
    { text: "Make sure this list is set by you—not by unconscious inertia." },
  ],
};

const orwell: JsonObject = {
  title: "Politics and the English Language",
  url: "https://www.orwellfoundation.com/the-orwell-foundation/orwell/essays-and-other-works/politics-and-the-english-language/",
  site: "The Orwell Foundation",
  author: "George Orwell",
  category: "culture",
  tags: ["writing", "language", "politics"],
  summary:
    "Orwell argues that sloppy language and foolish thinking feed each other, but that the decline can be reversed by deliberately dropping bad habits. He shows how stale metaphors, padded phrases, pretentious words and meaningless terms let writers avoid thinking, and how political writing uses vague, euphemistic language to defend the indefensible. He ends with six rules for writing that expresses thought rather than hiding it.",
  key_points: [
    "Language becomes ugly and inaccurate because our thoughts are foolish, but sloppy language also makes foolish thoughts easier, and the process can be reversed.",
    "Modern prose, especially political writing, is built from ready-made phrases rather than words chosen for their meaning.",
    "Dying metaphors, verbal false limbs, pretentious diction and meaningless words let writers skip the work of building their own sentences.",
    "Political language leans on euphemism, question-begging and cloudy vagueness because it often defends things too brutal to state plainly.",
    "If thought corrupts language, language can also corrupt thought: ready-made phrases can think your thoughts for you.",
    "His six rules: avoid familiar figures of speech, long words, needless words, the passive voice and jargon, and break any of them rather than write something barbarous.",
  ],
};

const trueFans: JsonObject = {
  title: "1,000 True Fans",
  url: "https://kk.org/thetechnium/1000-true-fans/",
  site: "The Technium",
  author: "Kevin Kelly",
  category: "work",
  tags: ["creators", "business"],
  summary:
    "Kelly argues that a creator does not need millions of customers to make a living: about a thousand true fans, each paying around $100 a year directly, can be enough. The web makes this possible by letting creators sell directly and keep the full price, and by putting even very niche work one click away from the people who want it. Cultivating fans takes real work, though, and does not suit everyone.",
  key_points: [
    "A true fan will buy anything you produce, and roughly a thousand of them can provide a living if you are content with a living rather than a fortune.",
    "The model depends on earning about $100 profit per true fan each year, with fans paying you directly.",
    "The number 1,000 is a rough order of magnitude, to be adjusted for what fans spend, what you need to live on and how big the team is.",
    "The internet puts the most obscure work one click away from the most popular, so even a one-in-a-million appeal can find its thousand fans.",
    "Crowdfunding lets fans pay for a creator's next work, and most successful Kickstarter projects have far fewer than a thousand backers.",
    "Cultivating true fans is time-consuming and not for everyone; creators can hire help or combine it with traditional intermediaries.",
  ],
};

const psychMoney: JsonObject = {
  title: "The Psychology of Money",
  url: "https://collabfund.com/blog/the-psychology-of-money/",
  site: "Collaborative Fund",
  author: "Morgan Housel",
  published_date: "2018-06-01",
  category: "money",
  tags: ["investing", "personal finance", "psychology"],
  summary:
    "Housel argues that doing well with money depends less on what you know than on how you behave, and that finance talks too much about what to do and too little about what happens in your head when you try to do it. He walks through twenty common flaws and biases in how people handle money, from underestimating luck and compounding to chasing social proof and short-term forecasts.",
  key_points: [
    "Grace Groner, a secretary who lived quietly, left $7 million to charity through decades of patient compounding, while a former Merrill Lynch executive went bankrupt on borrowed money.",
    "Investing is less the study of finance than the study of how people behave with money, and behaviour is hard to teach, even to very smart people.",
    "Every financial reward has a price beyond the visible fee, such as volatility and uncertainty, and people who try to dodge it usually get caught.",
    "Wealth is what you don't see: the cars not bought and the upgrades declined, so spending says little about how rich someone is.",
    "Room for error lets you stay in the game long enough for the odds to work for you; Housel argues that no risk that could wipe you out is worth taking.",
    "The common thread is humility, adaptability, long time horizons and scepticism of what is popular.",
  ],
};

const checklist: JsonObject = {
  title: "The Checklist",
  url: "https://www.newyorker.com/magazine/2007/12/10/the-checklist",
  site: "The New Yorker",
  author: "Atul Gawande",
  published_date: "2007-12-03",
  category: "health",
  tags: ["medicine", "health care"],
  summary:
    "Gawande argues that intensive care has become too complex for even highly trained specialists to carry out reliably from memory, and that simple checklists can prevent many of the errors that harm patients. He follows Peter Pronovost's checklists from Johns Hopkins to hospitals across Michigan, where they sharply cut infections and saved lives, and asks why medicine has been so slow to adopt them.",
  key_points: [
    "The average I.C.U. patient needs about 178 individual actions a day, so even a one per cent error rate means two errors a day for every patient.",
    "Line infections are so common they are treated as routine: eighty thousand people a year in the US get one, and they are fatal in five to twenty-eight per cent of cases.",
    "After Boeing's Model 299 crashed in 1935 because it was too complex to fly from memory, test pilots wrote a checklist, and the plane then flew 1.8 million miles without an accident.",
    "At Johns Hopkins, Pronovost's five-step checklist for central lines, with nurses allowed to stop doctors who skipped a step, cut the ten-day infection rate from eleven per cent to zero.",
    "In Michigan, I.C.U. infection rates fell by sixty-six per cent within three months, and in eighteen months the hospitals saved an estimated $175 million and more than fifteen hundred lives.",
    "Gawande argues that medicine prizes expert audacity but good care also needs the discipline of routine, and finds the slow uptake of Pronovost's work hard to justify.",
  ],
  quotes: [
    {
      text: "I.C.U. life support has become too much medicine for one person to fly.",
      note: "The B-17 parallel is what made the whole argument click.",
    },
    { text: "This is the reality of intensive care: at any point, we are as apt to harm as we are to heal." },
  ],
};

const unhappyMeals: JsonObject = {
  title: "Unhappy Meals",
  url: "https://michaelpollan.com/articles-archive/unhappy-meals/",
  site: "The New York Times Magazine",
  author: "Michael Pollan",
  published_date: "2007-01-28",
  category: "health",
  tags: ["food", "nutrition", "health"],
  summary:
    "Pollan argues that we have learned to think about food in terms of nutrients rather than foods, an ideology he calls nutritionism that serves the food industry, nutrition science and journalism better than it serves eaters. He argues that decades of nutrient-based advice have done little for public health, and proposes simple rules instead: eat food, not too much, mostly plants.",
  key_points: [
    "His short answer to what to eat to be healthy: eat food, not too much, mostly plants.",
    "After meat and dairy lobbying forced a 1977 Senate committee to soften its advice to eat less red meat, official guidance stopped naming foods and began speaking of nutrients.",
    "Pollan calls nutritionism an ideology rather than a science, and argues it suits processed-food makers, who can reformulate products and add health claims in a way whole foods cannot.",
    "Studying one nutrient at a time misleads: beta carotene that seemed protective in whole foods raised the risk of some cancers when taken as a supplement.",
    "Pollan notes that large diet studies rely on food-frequency questionnaires, and that people eat between a fifth and a third more than they report on them.",
    "The Western diet has shifted from whole foods to refined ones, from leaves to seeds, and from food culture to food science.",
  ],
  quotes: [
    { text: "Eat food. Not too much. Mostly plants." },
    {
      text: "Don’t eat anything your great-great-grandmother wouldn’t recognize as food.",
      note: "The easiest rule here to actually use at the supermarket.",
    },
  ],
};

// Shelf (2026-12-11): what the user thought of books, films, shows and games, and what friends
// told them to try. Reactions in their own words, never a catalogue. Recommenders are the People cast.
// Both quotes were checked against published sources (Piranesi's refrain and last line; the motto on
// the Traveling Symphony's lead caravan in Station Eleven).
const piranesi: JsonObject = {
  title: "Piranesi",
  kind: "book",
  creator: "Susanna Clarke",
  year: "2020",
  status: "finished",
  rating: 5,
  thoughts:
    "Read it in two sittings on holiday. The ending wrecked me, in a good way. Lend it to anyone who liked Earthsea.",
  quotes: [
    {
      text: "The Beauty of the House is immeasurable; its Kindness infinite.",
      note: "The whole book in one line.",
    },
  ],
  recommended_by: "Elena",
  finished_on: "2026-08-17",
  tags: ["fantasy", "mystery"],
};

const pastLives: JsonObject = {
  title: "Past Lives",
  kind: "film",
  creator: "Celine Song",
  year: "2023",
  status: "finished",
  rating: 5,
  thoughts: "Neither of us said a word on the walk home.",
  with: ["Priya"],
  where_watched: "Prince Charles Cinema",
  finished_on: "2026-09-26",
  tags: ["romance", "slow burn"],
};

const theBear: JsonObject = {
  title: "The Bear",
  kind: "show",
  creator: "Christopher Storer",
  year: "2022",
  status: "set_aside",
  rating: 4,
  thoughts: "The first two seasons are close to perfect. Then it stopped being about the kitchen.",
  seasons: [
    {
      season: "Season 2",
      note: "“Fishes” is the most stressful hour of television I have ever sat through.",
    },
    { season: "Season 3", note: "Gave up halfway through." },
  ],
  tags: ["drama", "food"],
};

const outerWilds: JsonObject = {
  title: "Outer Wilds",
  kind: "game",
  creator: "Mobius Digital",
  year: "2019",
  status: "on_the_list",
  thoughts: "Sam: go in knowing nothing, and don't look anything up, even when you're stuck.",
  recommended_by: "Sam",
  tags: ["mystery", "space"],
};

const tomorrowx3: JsonObject = {
  title: "Tomorrow, and Tomorrow, and Tomorrow",
  kind: "book",
  creator: "Gabrielle Zevin",
  year: "2022",
  status: "started",
  format: "audiobook",
  thoughts: "Halfway. The chapters about making games are the best part so far.",
  recommended_by: "Sam",
  tags: ["friendship", "games"],
};

const perfectDays: JsonObject = {
  title: "Perfect Days",
  kind: "film",
  creator: "Wim Wenders",
  year: "2023",
  status: "finished",
  rating: 4,
  thoughts: "Quiet in the best way. Made me want to notice more on the walk to work.",
  finished_on: "2026-06-07",
  tags: ["slow burn"],
};

const detectorists: JsonObject = {
  title: "Detectorists",
  kind: "show",
  creator: "Mackenzie Crook",
  year: "2014",
  status: "finished",
  rating: 5,
  thoughts:
    "Mum's favourite, and now mine. The gentlest thing on television. Save the Christmas special for last.",
  recommended_by: "Mum",
  tags: ["comedy", "cosy"],
};

const stardew: JsonObject = {
  title: "Stardew Valley",
  kind: "game",
  creator: "ConcernedApe",
  year: "2016",
  status: "finished",
  rating: 4,
  thoughts: "Played the first year in co-op. Much better together; on my own I just fished.",
  with: ["Lukas"],
  platform: "Switch",
  tags: ["cosy", "co-op"],
};

const stationEleven: JsonObject = {
  title: "Station Eleven",
  kind: "book",
  creator: "Emily St. John Mandel",
  year: "2014",
  status: "finished",
  rating: 4,
  thoughts:
    "Better than I expected from a pandemic novel. The travelling Shakespeare company is the heart of it.",
  quotes: [{ text: "Because survival is insufficient", note: "Painted on the lead caravan." }],
  finished_on: "2026-02-22",
  tags: ["sci-fi", "literary"],
};

const klara: JsonObject = {
  title: "Klara and the Sun",
  kind: "book",
  creator: "Kazuo Ishiguro",
  year: "2021",
  status: "on_the_list",
  thoughts: "Mum's book club read it. She says it's even sadder than Never Let Me Go, so not for the train.",
  recommended_by: "Mum",
  tags: ["literary"],
};

const shogun: JsonObject = {
  title: "Shōgun",
  kind: "show",
  year: "2024",
  status: "on_the_list",
  thoughts: "Marcus says to stick with it through the first two episodes.",
  recommended_by: "Marcus",
  tags: ["drama", "history"],
};

const spiritedAway: JsonObject = {
  title: "Spirited Away",
  kind: "film",
  creator: "Hayao Miyazaki",
  year: "2001",
  status: "finished",
  rating: 5,
  other_titles: ["千と千尋の神隠し"],
  thoughts: "The one I'd show anyone who thinks animation is only for children.",
  rewatches: [
    {
      on: "2026-11-01",
      note: "With Hannah's kids. They were scared of No-Face for about five minutes, then loved him.",
    },
  ],
  tags: ["animation"],
};

// Memory (2026-12-21): what any assistant should know, whichever app it lives in. The person pins the
// ones to always know, in the dashboard.
const memories: { key: string; who: Who; data: JsonObject }[] = [
  {
    key: "memShortAnswers",
    who: "user",
    data: {
      statement: "Prefers short answers, with details on request",
      kind: "preference",
      always_know: true,
    },
  },
  {
    key: "memVegetarian",
    who: "user",
    data: { statement: "Vegetarian at home, eats fish when out", kind: "preference", always_know: true },
  },
  {
    key: "memPottery",
    who: "agent",
    data: {
      statement: "Learning to throw pots on Thursday evenings",
      kind: "project",
      details: "Six-week beginners' course. Bowls so far; mugs next, once the handles stop falling off.",
      tags: ["pottery"],
    },
  },
  {
    key: "memBoiler",
    who: "agent",
    data: {
      statement: "The boiler loses pressure when the weather turns cold",
      details:
        "Top it up to 1.5 bar with the valve under the sink. The engineer said that's normal for its age.",
      tags: ["home"],
    },
  },
  {
    key: "memTrain",
    who: "agent",
    data: {
      statement: "Takes the train rather than flying within Europe",
      kind: "decision",
      details: "Decided after the Lisbon trip: slower, but the journey is part of the holiday.",
      tags: ["travel"],
    },
  },
  // Connected to people, recipes, articles and the shelf, so links into other packs have something to show.
  {
    key: "memKalymnos",
    who: "agent",
    data: {
      statement: "Planning a climbing trip to Kalymnos in May",
      kind: "project",
      details:
        "Flights to Athens, then the overnight ferry. Still to book: somewhere to stay in Masouri, and a rope that isn't ten years old.",
      tags: ["travel", "climbing"],
      related: [
        { record_id: seedRef("sarah"), note: "coming too; it was her idea" },
        { record_id: seedRef("aisha"), note: "might join for the second week" },
      ],
    },
  },
  {
    key: "memDinner",
    who: "agent",
    data: {
      statement: "Cooks one vegetarian main for everyone when friends come round",
      kind: "decision",
      details: "Easier than two dishes, and it suits nearly everybody.",
      tags: ["cooking", "hosting"],
      related: [
        { record_id: seedRef("chana"), note: "the one that always works" },
        { record_id: seedRef("sarah"), note: "vegetarian" },
        { record_id: seedRef("aisha"), note: "vegetarian" },
        { record_id: seedRef("marcus"), note: "halal" },
      ],
    },
  },
  {
    key: "memKey",
    who: "user",
    data: {
      statement: "Tom in 4B has our spare key",
      details:
        "We have his too. He waters the plants when we're away, and likes a jar of something in return.",
      tags: ["home"],
      related: [{ record_id: seedRef("tom"), note: "has the key" }],
    },
  },
  {
    key: "memMug",
    who: "agent",
    data: {
      statement: "Making a mug for Priya",
      kind: "project",
      details: "Third attempt. If the handle fails again, it's a small vase.",
      tags: ["pottery", "gifts"],
      related: [{ record_id: seedRef("priya"), note: "it's for her" }],
    },
  },
  {
    key: "memPlainWords",
    who: "user",
    data: {
      statement: "Likes plain words: no jargon, no filler",
      kind: "preference",
      details:
        "Goes for emails and anything drafted on my behalf. If a sentence works without a word, drop the word.",
      tags: ["writing"],
      related: [{ record_id: seedRef("orwell"), note: "where the rules come from" }],
    },
  },
  {
    key: "memIndexFunds",
    who: "agent",
    data: {
      statement: "Keeps savings in index funds and leaves them alone",
      kind: "decision",
      details: "Checks once a year, in January. No picking individual shares.",
      tags: ["money"],
      related: [{ record_id: seedRef("psychMoney"), note: "the essay that settled it" }],
    },
  },
  {
    key: "memPhones",
    who: "agent",
    data: {
      statement: "No phones at the dinner table",
      kind: "decision",
      tags: ["home"],
      related: [{ record_id: seedRef("tailEnd"), note: "decided after reading this" }],
    },
  },
  {
    key: "memGameNight",
    who: "agent",
    data: {
      statement: "Plays co-op games with Lukas on Sunday evenings",
      details: "Finished Stardew Valley together; looking for the next one. Nothing competitive.",
      tags: ["games"],
      related: [
        { record_id: seedRef("lukas"), note: "the other half of the team" },
        { record_id: seedRef("stardew"), note: "the one we finished" },
      ],
    },
  },
  {
    key: "memCoriander",
    who: "user",
    data: {
      statement: "Can't stand coriander",
      kind: "preference",
      details: "Swap in flat-leaf parsley or mint, or leave it out.",
      tags: ["cooking"],
      related: [{ record_id: seedRef("pho"), note: "leave it off the top" }],
    },
  },
  {
    key: "memBike",
    who: "agent",
    data: {
      statement: "Rides a 54 cm steel touring bike with 700x32 tyres",
      details: "Presta valves. The rear wheel was rebuilt in October.",
      tags: ["cycling"],
    },
  },
];

/**
 * The story: an agent captures people, recipes and articles over a few weeks, the user tidies some up in the
 * dashboard, and a handful of agent proposals are still waiting in the Pending Inbox. The people are
 * mostly friends and family, written as things worth remembering (2026-12-09), never as a pipeline.
 */
const storySteps: SeedStep[] = [
  { kind: "create", key: "sarah", pack: "relationships", who: "agent", data: sarah, daysLater: 0 },
  { kind: "create", key: "dev", pack: "relationships", who: "agent", data: dev, daysLater: 0 },
  // Recipes default to "suggest": agent captures wait in the Inbox until the user approves them.
  { kind: "create", key: "padThai", pack: "recipes", who: "agent", data: padThai, daysLater: 1 },
  { kind: "approve", key: "padThai", daysLater: 1 },
  { kind: "create", key: "mum", pack: "relationships", who: "user", data: mum, daysLater: 2 },
  { kind: "create", key: "grandad", pack: "relationships", who: "user", data: grandad, daysLater: 2 },
  { kind: "create", key: "priya", pack: "relationships", who: "agent", data: priya, daysLater: 3 },
  { kind: "create", key: "aisha", pack: "relationships", who: "agent", data: aisha, daysLater: 3 },
  { kind: "create", key: "katsu", pack: "recipes", who: "user", data: katsu, daysLater: 3 },
  { kind: "create", key: "shakshuka", pack: "recipes", who: "agent", data: shakshuka, daysLater: 4 },
  { kind: "approve", key: "shakshuka", daysLater: 5 },
  { kind: "create", key: "risotto", pack: "recipes", who: "user", data: risotto, daysLater: 5 },
  { kind: "create", key: "marcus", pack: "relationships", who: "agent", data: marcus, daysLater: 6 },
  { kind: "create", key: "lukas", pack: "relationships", who: "agent", data: lukas, daysLater: 6 },
  { kind: "create", key: "ragu", pack: "recipes", who: "user", data: ragu, daysLater: 7 },
  { kind: "create", key: "chana", pack: "recipes", who: "agent", data: chana, daysLater: 8 },
  { kind: "approve", key: "chana", daysLater: 8 },
  { kind: "create", key: "hannah", pack: "relationships", who: "agent", data: hannah, daysLater: 8 },
  { kind: "create", key: "elena", pack: "relationships", who: "agent", data: elena, daysLater: 9 },
  { kind: "create", key: "nora", pack: "relationships", who: "agent", data: nora, daysLater: 9 },
  { kind: "create", key: "greekSalad", pack: "recipes", who: "user", data: greekSalad, daysLater: 9 },
  { kind: "create", key: "muesli", pack: "recipes", who: "agent", data: muesli, daysLater: 10 },
  { kind: "create", key: "pho", pack: "recipes", who: "agent", data: pho, daysLater: 11 },
  { kind: "approve", key: "muesli", daysLater: 11 },
  { kind: "approve", key: "pho", daysLater: 11 },
  { kind: "create", key: "tacos", pack: "recipes", who: "agent", data: tacos, daysLater: 11 },
  { kind: "approve", key: "tacos", daysLater: 11 },
  { kind: "create", key: "sam", pack: "relationships", who: "agent", data: sam, daysLater: 11 },
  { kind: "create", key: "tom", pack: "relationships", who: "agent", data: tom, daysLater: 12 },
  { kind: "create", key: "carlos", pack: "relationships", who: "user", data: carlos, daysLater: 12 },
  { kind: "create", key: "banana", pack: "recipes", who: "user", data: banana, daysLater: 13 },
  { kind: "create", key: "pancakes", pack: "recipes", who: "user", data: pancakes, daysLater: 13 },
  { kind: "create", key: "kimchiRice", pack: "recipes", who: "agent", data: kimchiRice, daysLater: 13 },
  { kind: "approve", key: "kimchiRice", daysLater: 13 },
  { kind: "create", key: "tailEnd", pack: "articles", who: "agent", data: tailEnd, daysLater: 13 },
  { kind: "create", key: "orwell", pack: "articles", who: "agent", data: orwell, daysLater: 13 },
  { kind: "create", key: "trueFans", pack: "articles", who: "agent", data: trueFans, daysLater: 14 },
  { kind: "create", key: "psychMoney", pack: "articles", who: "agent", data: psychMoney, daysLater: 14 },
  { kind: "create", key: "checklist", pack: "articles", who: "agent", data: checklist, daysLater: 15 },
  { kind: "create", key: "unhappyMeals", pack: "articles", who: "agent", data: unhappyMeals, daysLater: 15 },
  { kind: "create", key: "stationEleven", pack: "shelf", who: "user", data: stationEleven, daysLater: 14 },
  { kind: "create", key: "perfectDays", pack: "shelf", who: "agent", data: perfectDays, daysLater: 14 },
  { kind: "create", key: "piranesi", pack: "shelf", who: "agent", data: piranesi, daysLater: 15 },
  { kind: "create", key: "detectorists", pack: "shelf", who: "agent", data: detectorists, daysLater: 15 },
  { kind: "create", key: "stardew", pack: "shelf", who: "user", data: stardew, daysLater: 15 },
  { kind: "create", key: "pastLives", pack: "shelf", who: "agent", data: pastLives, daysLater: 16 },
  { kind: "create", key: "theBear", pack: "shelf", who: "agent", data: theBear, daysLater: 16 },
  { kind: "create", key: "tomorrowx3", pack: "shelf", who: "agent", data: tomorrowx3, daysLater: 16 },
  { kind: "create", key: "klara", pack: "shelf", who: "agent", data: klara, daysLater: 17 },
  { kind: "create", key: "spiritedAway", pack: "shelf", who: "agent", data: spiritedAway, daysLater: 17 },
  { kind: "create", key: "outerWilds", pack: "shelf", who: "agent", data: outerWilds, daysLater: 18 },
  { kind: "create", key: "shogun", pack: "shelf", who: "agent", data: shogun, daysLater: 18 },
  // "Remember that…": asked for, so saved directly (the seeder states that the user asked).
  ...memories.map(
    (m): SeedStep => ({
      kind: "create",
      pack: "memory",
      mode: "auto",
      daysLater: 18,
      ...m,
    }),
  ),
  // The user corrects things in the dashboard (applied directly).
  {
    kind: "update",
    key: "padThai",
    who: "user",
    data: {
      personal_tweaks: "- Double the tamarind if it tastes flat.\n- Works well with tofu instead of eggs.",
      bookmarked: true,
    },
    daysLater: 14,
  },
  {
    kind: "update",
    key: "mum",
    who: "user",
    data: {
      last_contact_date: "2026-11-29",
      touchpoints: [
        { date: "2026-11-29", summary: "Sunday call; the greenhouse is finally finished.", channel: "call" },
      ],
      // Ticked off in the dashboard.
      follow_ups: [
        { what: "Book the train for Christmas", due: "2026-12-01", done: true, created: "2026-11-29" },
      ],
    },
    daysLater: 15,
  },
  // An agent logs a lunch and a follow-up: it changes an existing value (last contact), so it is staged
  // and the user approves it from the Inbox.
  {
    kind: "update",
    key: "sarah",
    who: "agent",
    data: {
      last_contact_date: "2026-11-20",
      touchpoints: [
        ...(sarah.touchpoints as JsonObject[]),
        {
          date: "2026-11-20",
          summary: "Lunch; she just got back from a climbing trip in Kalymnos.",
          channel: "in_person",
        },
      ],
      // No date given: an open loop without a deadline.
      follow_ups: [{ what: "Intro her to Dev about the platform role", created: "2026-11-20" }],
    },
    daysLater: 16,
  },
  { kind: "approve", key: "sarah", daysLater: 16 },
  // Additive agent updates (filling an empty field) apply directly.
  { kind: "update", key: "elena", who: "agent", data: { birthday: "--03-07" }, daysLater: 17 },
  // "Keep those lines": quotes appended to a saved article, so applied directly (additive).
  {
    kind: "update",
    key: "orwell",
    who: "agent",
    data: {
      quotes: [
        { text: "The great enemy of clear language is insincerity." },
        {
          text: "What is above all needed is to let the meaning choose the word, and not the other way about.",
          note: "Above my desk for editing days.",
        },
      ],
    },
    daysLater: 17,
  },
  {
    kind: "update",
    key: "trueFans",
    who: "agent",
    data: {
      quotes: [
        {
          text: "If you have roughly a thousand of true fans like this (also known as super fans), you can make a living — if you are content to make a living but not a fortune.",
          note: "Good antidote to chasing follower counts.",
        },
        { text: "You don’t need a million fans to justify producing something new." },
      ],
    },
    daysLater: 17,
  },
  {
    kind: "update",
    key: "psychMoney",
    who: "agent",
    data: {
      quotes: [
        {
          text: "Wealth, in fact, is what you don’t see.",
          note: "For whenever someone's car or house makes me feel behind.",
        },
        {
          text: "The line between bold and reckless is thinner than people think, and you cannot believe in risk without believing in luck, because they are two sides of the same coin.",
        },
      ],
    },
    daysLater: 17,
  },
  // The user's own notes, written in the dashboard.
  {
    kind: "update",
    key: "tailEnd",
    who: "user",
    data: {
      notes:
        "Did the maths for my own parents and it was sobering. **Booking a trip home this spring** instead of waiting for the holidays.",
    },
    daysLater: 18,
  },
  {
    kind: "update",
    key: "checklist",
    who: "user",
    data: {
      notes:
        "Struck that the hard part in Michigan was stocking the right soap and drapes. Which boring steps in my own work deserve a checklist?",
    },
    daysLater: 18,
  },
  // Links between records (2026-12-11): an assistant connects what the user mentioned, additively,
  // so they apply directly. `seedRef` is resolved to the record's id by the seeder.
  ...(
    [
      ["detectorists", "mum", "recommended it"],
      ["klara", "mum", "her book club read it"],
      ["outerWilds", "sam", "recommended it"],
      ["tomorrowx3", "sam", "recommended it"],
      ["piranesi", "elena", "recommended it"],
      ["shogun", "marcus", "recommended it"],
      ["pastLives", "priya", "watched it together"],
      ["stardew", "lukas", "plays co-op with me"],
      ["spiritedAway", "hannah", "watched it with her kids"],
      ["lukas", "aisha", "her flatmate in Berlin"],
    ] as const
  ).map(
    ([key, to, note]): SeedStep => ({
      kind: "update",
      key,
      who: "agent",
      data: { related: [{ record_id: seedRef(to), note }] },
      daysLater: 18,
    }),
  ),
  // The user archives an old recipe.
  { kind: "archive", key: "banana", who: "user", daysLater: 18 },
  // "Finished Tomorrow, and Tomorrow, and Tomorrow": the status was already set, so the agent's
  // change is staged in Suggestions rather than applied.
  {
    kind: "update",
    key: "tomorrowx3",
    who: "agent",
    data: {
      status: "finished",
      rating: 4,
      thoughts:
        "Halfway. The chapters about making games are the best part so far.\n\nFinished it on the flight home. Sadder than I expected; Sam was right about the ending.",
    },
    daysLater: 19,
  },
  // Still waiting in the Pending Inbox:
  // Changes an existing value (where she lives), so it waits for the user.
  { kind: "update", key: "aisha", who: "agent", data: { location: "Lisbon, Portugal" }, daysLater: 19 },
  {
    kind: "create",
    key: "jamie",
    pack: "relationships",
    who: "agent",
    data: jamie,
    mode: "suggest",
    daysLater: 20,
  },
  { kind: "create", key: "paella", pack: "recipes", who: "agent", data: paella, daysLater: 20 },
  // Ticks off an existing gift idea, so it waits for the user too.
  {
    kind: "update",
    key: "mum",
    who: "agent",
    data: { gift_ideas: [{ idea: "Rose bush for the front garden", purchased: true }] },
    daysLater: 21,
  },
];

/**
 * Adds the demo photos (`recipe-photos.ts`) the way the app allows: photos are set in the dashboard,
 * never by an assistant (recipes skill). A recipe the user wrote carries its photo from the start; one
 * an agent captured gets it in a dashboard edit right after the user approves it. A recipe still
 * waiting in the Inbox gets none.
 */
export function withRecipePhotos(steps: readonly SeedStep[]): SeedStep[] {
  const agentCreated = new Set<string>();
  const out: SeedStep[] = [];
  for (const step of steps) {
    if (step.kind === "create" && step.pack === "recipes") {
      const photo = recipePhoto(step.key);
      if (photo && step.who === "user") {
        out.push({ ...step, data: { ...step.data, photo } });
        continue;
      }
      if (photo) agentCreated.add(step.key);
    }
    out.push(step);
    if (step.kind === "approve" && agentCreated.has(step.key)) {
      const photo = recipePhoto(step.key);
      if (photo)
        out.push({ kind: "update", key: step.key, who: "user", data: { photo }, daysLater: step.daysLater });
    }
  }
  return out;
}

export const demoSteps: SeedStep[] = withRecipePhotos(storySteps);
