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

export type SeedStep =
  /** Create a record; `key` names it for later steps. `mode: "suggest"` stages it in the Inbox. */
  | {
      kind: "create";
      key: string;
      pack: string;
      who: Who;
      data: JsonObject;
      mode?: "suggest";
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

const greenCurry: JsonObject = {
  title: "Thai Green Curry",
  cuisine: "thai",
  tags: ["weeknight", "spicy"],
  servings: 3,
  prep_time_minutes: 15,
  cook_time_minutes: 20,
  ingredients: [
    { item: "green curry paste", quantity: 3, unit: "tbsp" },
    { item: "coconut milk", quantity: 400, unit: "ml" },
    { item: "chicken thighs", quantity: 500, unit: "g", note: "sliced" },
    { item: "thai aubergines", quantity: 150, unit: "g", note: "or courgette" },
    { item: "green beans", quantity: 100, unit: "g", note: "in 4 cm lengths" },
    { item: "fish sauce", quantity: 1, unit: "tbsp" },
    { item: "palm sugar", quantity: 1, unit: "tsp" },
    { item: "thai basil", note: "a handful" },
  ],
  instructions: [
    "Fry the paste in the thick top of the coconut milk until it splits and smells fragrant.",
    "Add the chicken, then the rest of the coconut milk, the aubergines and the beans.",
    "Simmer for 12 minutes; season with fish sauce and sugar.",
    "Stir through the basil and serve with jasmine rice.",
  ],
  personal_tweaks: "- Two tablespoons of paste is plenty for Mum.",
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

/**
 * The story: an agent captures people and recipes over a few weeks, the user tidies some up in the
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
  { kind: "create", key: "greenCurry", pack: "recipes", who: "user", data: greenCurry, daysLater: 12 },
  { kind: "create", key: "banana", pack: "recipes", who: "user", data: banana, daysLater: 13 },
  { kind: "create", key: "pancakes", pack: "recipes", who: "user", data: pancakes, daysLater: 13 },
  { kind: "create", key: "kimchiRice", pack: "recipes", who: "agent", data: kimchiRice, daysLater: 13 },
  { kind: "approve", key: "kimchiRice", daysLater: 13 },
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
  // The user archives an old recipe.
  { kind: "archive", key: "banana", who: "user", daysLater: 18 },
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
