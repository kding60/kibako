/**
 * Demo recipe photos (spec 02 "Change (2026-12-07): demo recipe photos", photo-first round 2; uploads
 * since 2026-12-08, spec 07 D8): which photo each seeded recipe gets, keyed by the seed step key. The
 * files in `./photos/` are seed input: `seedDemo` uploads each through `MediaService.upload` (the
 * dashboard's pipeline) and the recipe stores the resulting `/media/<id>`. To swap a pick, add the
 * new file to `./photos/`, edit its entry here and its row in `photos/CREDITS.md`.
 *
 * Sources: Wikimedia Commons, public domain / CC0 or CC BY only (never BY-SA, NC or ND). Every file
 * was cropped to 3:2, resized to 2000x1333 and re-encoded as JPEG (≤ 350 KB, metadata dropped).
 *
 * Every recipe in the demo has a photo of that dish, except the one still waiting in the Inbox
 * (Paella Valenciana): an assistant's suggestion never carries a photo, so it gets none.
 */
import { fileURLToPath } from "node:url";
import type { JsonObject } from "@core/domain";

interface Pick {
  file: string;
  alt: string;
  author: string;
  license: string;
  page: string;
}

const COMMONS = "https://commons.wikimedia.org/wiki/File:";

export const RECIPE_PHOTO_PICKS: Readonly<Record<string, Pick>> = {
  // biome-ignore format: one line per pick, so a swap is a one-line edit
  padThai: { file: "pad-thai-chives.jpg", alt: "Pad thai topped with garlic chives and crushed peanuts on a blue plate, chopsticks beside it", author: "Chainwit.", license: "CC BY 4.0", page: "Ang_Thong_(2024)_-_%22ancient%22_pad_thai_%E0%B8%9C%E0%B8%B1%E0%B8%94%E0%B9%84%E0%B8%97%E0%B8%A2%E0%B9%82%E0%B8%9A%E0%B8%A3%E0%B8%B2%E0%B8%93.jpg" },
  // biome-ignore format: one line per pick
  shakshuka: { file: "shakshuka-skillet.jpg", alt: "Shakshuka: eggs poached in tomato and pepper sauce with crumbled feta, in a skillet on the hob", author: "Joe Mahoney", license: "CC BY 2.0", page: "Shakshuka1.jpg" },
  // biome-ignore format: one line per pick
  ragu: { file: "tagliatelle-ragu.jpg", alt: "Tagliatelle with beef ragù and grated Parmesan on a white plate", author: "wordridden", license: "CC BY 2.0", page: "Tagliatelle_rag%C3%B9_bolognese_01.jpg" },
  // biome-ignore format: one line per pick
  muesli: { file: "muesli-berries.jpg", alt: "Muesli with yoghurt, raspberries, blackberries and a strawberry in a white bowl", author: "David Stewart", license: "CC BY 2.0", page: "Muesli_with_Berries.jpg" },
  // biome-ignore format: one line per pick
  pho: { file: "beef-pho.jpg", alt: "Beef pho: rice noodles and sliced beef in clear broth with coriander, spring onion and red chilli", author: "Andy Li", license: "CC0 1.0", page: "Beef_Pho_(M)_-_Milk_No_Sugar.jpg" },
  // biome-ignore format: one line per pick
  banana: { file: "banana-bread-loaf.jpg", alt: "Banana bread loaf, partly sliced, on a wooden board", author: "Shisma", license: "CC BY 4.0", page: "Banana_bread_slices.jpg" },
  // biome-ignore format: one line per pick
  katsu: { file: "pork-katsu-cutlet.jpg", alt: "Pork katsu curry: a sliced breaded pork cutlet on rice, with Japanese curry sauce filling the front of a white plate", author: "Ocdp", license: "CC0 1.0", page: "Katsu-curry_002.jpg" },
  // biome-ignore format: one line per pick
  risotto: { file: "mushroom-leek-risotto.jpg", alt: "Mushroom and leek risotto topped with crisp mushrooms and thyme in a grey bowl", author: "spurekar", license: "CC BY 2.0", page: "Mushroom_and_Leek_Risotto_(49535206656).jpg" },
  // biome-ignore format: one line per pick
  chana: { file: "chana-masala-naan.jpg", alt: "Chana masala, chickpeas in a tomato and onion sauce, in a brass bowl with garlic naan behind", author: "Tony Webster", license: "CC BY 2.0", page: "Indian_Food_-_Chana_Masala_and_Naan_(53372325644).jpg" },
  // biome-ignore format: one line per pick
  greekSalad: { file: "greek-salad-bowl.jpg", alt: "Greek salad with tomato, cucumber, peppers, black olives and feta in a dark bowl", author: "Geoff Peters", license: "CC BY 2.0", page: "Greek_salad_(5178297958).jpg" },
  // biome-ignore format: one line per pick
  tacos: { file: "carnitas-tacos-avocado.jpg", alt: "Pork carnitas tacos with avocado, onion and coriander on corn tortillas", author: "RightCowLeftCoast", license: "CC BY 4.0", page: "Salud_Carnitas_tacos.jpg" },
  // biome-ignore format: one line per pick
  greenCurry: { file: "green-curry-chicken.jpg", alt: "Green curry with chicken, Thai basil, green beans and aubergine on a white plate", author: "Guilhem Vellut", license: "CC BY 2.0", page: "Green_curry_with_chicken,_Le_Petit_Laotien,_Montparnasse,_Paris_002.jpg" },
  // biome-ignore format: one line per pick
  pancakes: { file: "banana-blueberry-pancakes.jpg", alt: "A stack of pancakes topped with banana slices, blueberries and icing sugar on a blue plate, a jug of maple syrup beside it", author: "Andy Li", license: "CC0 1.0", page: "American_Pancakes_with_banana_and_blueberries_-_Jonny%27s_Goring_Bar_%26_Kitchen_2026-01-29.jpg" },
  // biome-ignore format: one line per pick
  kimchiRice: { file: "kimchi-fried-rice-egg.jpg", alt: "Kimchi fried rice topped with a fried egg and spring onions", author: "Sharon Ang", license: "CC0 1.0", page: "Kimchi_fried_rice.jpg" },
};

/** Folder of the bundled seed photos. */
export const SEED_PHOTO_DIR = fileURLToPath(new URL("./photos/", import.meta.url));

/**
 * Placeholder `src` in the seed steps: `seedDemo` uploads `./photos/<file>` and replaces it with the
 * upload's `/media/<id>` before the step reaches the services (the Validation Gate never sees it).
 */
export const SEED_PHOTO_PREFIX = "seed-photo:";

/** The `photo` value for a seed key, with a placeholder `src` (see SEED_PHOTO_PREFIX), or undefined. */
export function recipePhoto(key: string): JsonObject | undefined {
  const pick = Object.hasOwn(RECIPE_PHOTO_PICKS, key) ? RECIPE_PHOTO_PICKS[key] : undefined;
  if (!pick) return undefined;
  return {
    src: `${SEED_PHOTO_PREFIX}${pick.file}`,
    alt: pick.alt,
    credit: { author: pick.author, license: pick.license, source_url: `${COMMONS}${pick.page}` },
  };
}
