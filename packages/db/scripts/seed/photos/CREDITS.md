# Recipe photo credits

Demo photos for the seeded recipes (`pnpm db:seed`), from Wikimedia Commons. Since 2026-12-08 (spec 07) these files are **seed input only**: the seed uploads each one through the app's upload pipeline (`MediaService.upload`: three WebP sizes, metadata stripped) into the configured media store, and the recipes reference `/media/<id>`. They are no longer served from `apps/web/public`. Only public domain, CC0 and CC BY licences are used (no BY-SA, NC or ND), and only photos whose licence Commons states without a pending review (no "review needed" tags). Every file was **cropped to 3:2, resized to 2000 × 1333 and re-encoded as JPEG** (at most 350 KB, metadata removed); nothing else was changed. The recipe page shows each photo's credit with a link to its file page.

Which recipe gets which file: `packages/db/scripts/seed/recipe-photos.ts`. To swap a photo, add the new file, update its row here and its entry there, delete the old file, and run `pnpm db:seed --reset`.

| File | Recipe | Commons file | Author | Licence | Source |
|---|---|---|---|---|---|
| `pad-thai-chives.jpg` | Weeknight Pad Thai | Ang Thong (2024) - "ancient" pad thai ผัดไทยโบราณ.jpg | Chainwit. | CC BY 4.0 | https://commons.wikimedia.org/wiki/File:Ang_Thong_(2024)_-_%22ancient%22_pad_thai_%E0%B8%9C%E0%B8%B1%E0%B8%94%E0%B9%84%E0%B8%97%E0%B8%A2%E0%B9%82%E0%B8%9A%E0%B8%A3%E0%B8%B2%E0%B8%93.jpg |
| `shakshuka-skillet.jpg` | Shakshuka | Shakshuka1.jpg | Joe Mahoney | CC BY 2.0 | https://commons.wikimedia.org/wiki/File:Shakshuka1.jpg |
| `tagliatelle-ragu.jpg` | Slow-Cooked Beef Ragù | Tagliatelle ragù bolognese 01.jpg | wordridden (Flickr) | CC BY 2.0 | https://commons.wikimedia.org/wiki/File:Tagliatelle_rag%C3%B9_bolognese_01.jpg |
| `muesli-berries.jpg` | Muesli with Yoghurt and Berries | Muesli with Berries.jpg | David Stewart | CC BY 2.0 | https://commons.wikimedia.org/wiki/File:Muesli_with_Berries.jpg |
| `beef-pho.jpg` | Beef Pho | Beef Pho (M) - Milk No Sugar.jpg | Andy Li | CC0 1.0 | https://commons.wikimedia.org/wiki/File:Beef_Pho_(M)_-_Milk_No_Sugar.jpg |
| `banana-bread-loaf.jpg` | Banana Bread (archived) | Banana bread slices.jpg | Shisma | CC BY 4.0 | https://commons.wikimedia.org/wiki/File:Banana_bread_slices.jpg |
| `pork-katsu-cutlet.jpg` | Pork Katsu Curry | Katsu-curry 002.jpg (a pork cutlet curry, per its Commons categories) | Ocdp | CC0 1.0 | https://commons.wikimedia.org/wiki/File:Katsu-curry_002.jpg |
| `mushroom-leek-risotto.jpg` | Mushroom and Leek Risotto | Mushroom and Leek Risotto (49535206656).jpg | spurekar | CC BY 2.0 | https://commons.wikimedia.org/wiki/File:Mushroom_and_Leek_Risotto_(49535206656).jpg |
| `chana-masala-naan.jpg` | Chana Masala | Indian Food - Chana Masala and Naan (53372325644).jpg | Tony Webster | CC BY 2.0 | https://commons.wikimedia.org/wiki/File:Indian_Food_-_Chana_Masala_and_Naan_(53372325644).jpg |
| `greek-salad-bowl.jpg` | Greek Salad | Greek salad (5178297958).jpg | Geoff Peters from Vancouver, BC, Canada | CC BY 2.0 | https://commons.wikimedia.org/wiki/File:Greek_salad_(5178297958).jpg |
| `carnitas-tacos-avocado.jpg` | Pork Carnitas Tacos | Salud Carnitas tacos.jpg | RightCowLeftCoast | CC BY 4.0 | https://commons.wikimedia.org/wiki/File:Salud_Carnitas_tacos.jpg |
| `green-curry-chicken.jpg` | Thai Green Curry | Green curry with chicken, Le Petit Laotien, Montparnasse, Paris 002.jpg | Guilhem Vellut from Paris, France | CC BY 2.0 | https://commons.wikimedia.org/wiki/File:Green_curry_with_chicken,_Le_Petit_Laotien,_Montparnasse,_Paris_002.jpg |
| `banana-blueberry-pancakes.jpg` | Banana Blueberry Pancakes | American Pancakes with banana and blueberries - Jonny's Goring Bar & Kitchen 2026-01-29.jpg | Andy Li | CC0 1.0 | https://commons.wikimedia.org/wiki/File:American_Pancakes_with_banana_and_blueberries_-_Jonny%27s_Goring_Bar_%26_Kitchen_2026-01-29.jpg |
| `kimchi-fried-rice-egg.jpg` | Kimchi Fried Rice | Kimchi fried rice.jpg | Sharon Ang | CC0 1.0 | https://commons.wikimedia.org/wiki/File:Kimchi_fried_rice.jpg |

Licences: [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/), [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

No photo: Paella Valenciana, the recipe an assistant suggested that is still waiting in Suggestions. Assistants never set a photo, so it shows the cover's tint and dish icon if you approve it.
