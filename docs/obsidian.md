# Kibako in Obsidian

A plugin that draws typed markdown notes as Kibako cards and pages. The notes are the only copy of the data: there is no database or account, and git (or Obsidian Sync) covers history and undo.

- [Install](#install-into-a-vault), [Home and the sidebar](#home-and-the-sidebar), [notes](#notes), [types](#types)
- [Assistants](#assistants): in the vault, on this computer, or on your phone
- [Suggestions](#suggestions): approving what an assistant wants to change

## Install into a vault

```bash
pnpm install
pnpm obsidian:install /path/to/vault
```

This builds and copies three things, and prints each one:

| Where | What |
| --- | --- |
| `.obsidian/plugins/kibako` | The plugin |
| `.claude/skills/kibako` | Instructions for AI assistants, the checker, and a server for desktop apps |
| `_types/` | Starter types (recipe, person, article, shelf, idea, stock, memory, and problem, pattern and topic for studying). A type that is already there is never overwritten |

Then turn on Kibako in Settings → Community plugins. Run the same command again to update. Needs Obsidian 1.10.2 or later.

## Home and the sidebar

**Home** has the day's date, a **New note** button, suggestions waiting for you, promises, reviews and birthdays coming up, and the notes that changed last. Open it from the box icon in the ribbon. It opens by itself when no other tab is open, or every time with "Start at Home" in Kibako's settings.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/home-dark.webp">
  <img src="images/home.webp" alt="Home: two changes waiting for review, the collections with those for Study under their own heading, recently changed notes, and promises, reviews and birthdays coming up.">
</picture>

The left sidebar is Kibako's or Obsidian's own file list. In the Kibako one, **Kibako** at the top opens Home. Beside it are a button to find a note by name (Obsidian's Quick switcher, also Cmd+O, or Ctrl+O on Windows and Linux) and one that shows the folders instead. That row stays above the folders, where the same button leads back. Obsidian’s own tabs for files, search, bookmarks and Kibako, at the very top, are hidden meanwhile, on a computer; searching inside notes is still Cmd+Shift+F, or Ctrl+Shift+F. They come back while search or bookmarks is open there, and for good with “Hide Obsidian's sidebar tabs” off in Kibako's settings. "Kibako: Switch sidebar between Kibako and folders" does the same from the command palette, and can have a hotkey. Below are **New note**, Inbox, Journal, the notes you pinned and every type. New note asks what to make, with the type you are looking at first, so Enter is enough. Point at a type for how many notes it has and a plus that starts one; the pencil beside Journal opens today's note or makes it. Turning the plugin on in Obsidian's settings opens both the sidebar and Home, so turning it off and on brings them back if you have closed them.

To keep a note at hand, right-click it and choose **Pin to sidebar**; on a phone, that is in the note's own menu, behind the three dots. Pinned notes, of any kind, stand under **Pinned**, above the collections, until you choose **Unpin from sidebar** or press the pin beside the name. One at the top of your vault is then listed there instead of under **Other notes**. A pin follows its note when you rename or move it in Obsidian. Pins are kept in Kibako's settings, not in the note.

Collections that belong together can share a category: put `category: Study` in each of their type files, and the sidebar lists them under **Study** instead of under Collections. The heading opens a page with those collections, what is coming up in them and what changed last. Only the listing changes; the notes stay in their folders.

The arrow beside a heading closes that part of the sidebar and opens it again. Drag a pinned note, a collection, **Notes** or a folder to another place under its heading, or a heading to move all of it; on a phone, hold it for a moment first. With the keyboard, Alt (Option on a Mac) and the up or down arrow move the one you are on. Home has the headings and the collections in the same order, and so does the category’s page. A new type first stands where it would by name. Moving a collection to another heading is done with `category` in its type file.

A note without a type can go with a collection, such as one on what makes you finish an idea: keep it in the collection’s own folder, here `ideas/`, or anywhere below it. When folders of types are inside each other, the nearest one counts. The collection’s page lists these under **Notes**, below the cards, with their first line and when they changed. They are not ideas themselves, so they are not counted, filtered or picked at random. Obsidian’s own Table leaves them out.

A note can go with a whole category instead, such as a cheat sheet that is neither a problem nor a topic: keep it in the folder that holds the category’s collections, here `study/`, or in a folder there that isn’t a collection’s. This works while every type kept in that folder has the same category. A folder at the top of the vault with the category’s name works too, wherever its types are: for a category Life whose collections are in `ideas/` and `people/`, that is `life/`. The sidebar has **Notes** for these under the collections, and the category’s page lists them. Those kept in a collection’s own folder are only on that collection’s page.

With a mouse you can drag such a note to where it belongs, from any list it is in except **Pinned**, where dragging changes the order: onto a collection, a category, the Inbox or a folder in the sidebar, or onto another folder’s list on the page of Other notes. An outline shows where it would go. This moves the file, and links to it follow, as with Obsidian’s own “Move file to…”; **Undo** in the message moves it back. The note stays an ordinary one: dropped on Ideas it is under **Notes** there, and **Turn into…** makes it an idea. Dropped on a category, it goes in the folder that holds the category’s collections, such as `study/`, or else in one with the category’s name, which is made when it isn’t there. Cards can’t be dragged, since the type in their properties says which collection they are in, and neither can days of the Journal. On a phone, use “Move file to…”.

Home and the sidebar are built from your types, so a new file in `_types/` appears there by itself. The first sentence of a type file says what the collection is for, on its category's page and while the collection is still empty.

**New note** asks what it is. What goes with the page you are on comes first; from Home or a folder, the first is **Note**, an ordinary one without a type. It goes in the [Inbox](#inbox), which is made when there is none, and from there to where it belongs. If you hide the inbox folder, or it is a collection’s or a category’s, the note goes where Obsidian puts new ones; the list says where.

When you know where a note belongs, right-click the collection, category or folder, in the sidebar or on a page, and choose **New note**: an ordinary note is made in that folder, its name ready to be typed. A collection also has one for its own kind there, such as **New idea**, as the plus beside it does. On a phone, hold the row for a moment; in the sidebar that moves a row that can change places, so do it on Home or the category’s page. **New note** is missing where the folder is another collection’s, as when two types share one, or a category has none of its own.

Right-click a note wherever Kibako lists it, on a card, a row or a link, for the menu Obsidian's file list has: pin it to the sidebar, open it in a new tab or to the right, rename, move, copy, bookmark or delete it, copy its path, or show it in the folders. A note with a type also has **Edit note**, which opens its markdown, and one without has **Turn into…**.

The path in the bar above a note or a collection stays in Kibako too: in `study / problems`, **problems** opens Problems and **study** opens the Study page. A folder Kibako has no page for is shown in Obsidian's file list, and so is every folder while the sidebar shows the folders.

A collection opens as cards, as a list where the names matter most, or as a table where the figures are what you compare, such as Stocks. In that table a figure can stand on a line that shows how far it has been, with a tick for what it is measured against (a line under the table says so); a click on a heading orders by it, and a second click turns the order round (in a narrow pane, the menu and the button beside it). A column no note has anything for is left out. In the list, notes with something to do, such as a review or a promise, stand above the list with the reason. **Table**, at the bottom of the **Display** menu, opens Obsidian's own table, where you can sort, group and edit values in place; the menu at its top left goes back ("Cards", or "Overview" for such a table). Its headings and columns are set when the collection is first opened and are yours to change after that; delete the `.base` file to get the starting table back. A type can also stand its covers upright, for books and posters, as the Shelf does once one of its notes has a `cover`; until then they are plain cards. Obsidian's bar is not shown above the cards, as what it does is in the page's own header. It is there while a filter or a group set in it changes what you see, and **Filter bar** in **Display** shows it until you leave the cards.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/recipes-dark.webp">
  <img src="images/recipes.webp" alt="Recipes in an Obsidian vault as photo cards with time, calories, rating and tags, beside a sidebar of articles, memory, people, recipes, shelf and stocks, with patterns, problems and topics under Study.">
</picture>

**Search**, the magnifier at the top or Cmd+F (Ctrl+F), narrows the cards to the notes that have every word you type in their name, aliases or properties: `peanuts` finds everyone allergic to them, `medium graph` the problems that are both. It doesn't look in the text of the notes; Obsidian's own search does that. In **Table** it looks in the columns that are shown. What it looks in is the `order` list of the first view in the collection's `.base` file, written when the collection is first opened. For a file that has no such list, or after you add a field to the type, add the field there, or delete the file to get a new one.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/table-dark.webp">
  <img src="images/table.webp" alt="The recipes as an Obsidian table with small photos, cuisine, servings, times, calories and tags.">
</picture>

**Display**, at the top of a collection, changes how you see it: as cards, a list or, when the type has columns, a table; small, medium or large cards; roomy rows, or compact ones, where a list has one line for each note and a table only the figures; and what each note shows, such as pictures, times or tags. The change is made while the menu is open, and **Back to how it was** undoes all of it. Each collection keeps its own, in the view in its `.base` file, so it goes where the vault goes. The notes and the type file stay as they are. For a base shown inside another note, layout, size, rows and pictures are in Obsidian's own menu for the view.

A type can put a line above its cards, with menus to show only some of the notes. **Sort by**, for the order, is at the top beside Display. A menu says what you chose in it, and **Show all** clears them. Before those, a type can have a button for each kind of note, as the Shelf does: one press shows only that kind, and **All** shows the rest again. In the order of something with set options, such as a status, cards stand under a heading for each. What you choose stays until you close Obsidian.

**Archive** puts a note away without deleting or moving it: it leaves its collection, the counts, Home and "Pick one at random". It is the box at the top of a note's page, and in the menu Obsidian has for a file. Once a collection has archived notes, a menu above it says **Archived**: **Show archived** puts them among the others, each marked, and **Only archived** shows just those. **Unarchive** on the note's page takes it out again. A note without a type is archived from the same menu; the button at the end of its list shows it again, marked. It is one property, `archived: true`, that works in every type. Links to the note, and searching for it in Obsidian, work as before, and Obsidian's own Table lists it like any other. An assistant on the server can only suggest archiving a note, and search still finds archived ones for it, marked as such.

A type with a bookmark, such as "bookmarked" for recipes or "important" for things to learn, has it on every card and row and at the top of the page. Click it to set it. On cards and rows, one that is not set shows when you point at the note; on a phone it is always there. People has a star for those you talk to most, and keeps them together under **Favorites**, above the list. Another type shown as a list can do the same: name its checkbox under `collection` too, as `first: favorite`. They stay in the list below too, and when only ticked ones are shown there is just the list.

For something you practise, such as problems or flash cards, a type can have a rating of how well you know it. The stars are on every row and at the top of the page: click one to set it, click it again to take it away. The first menu has **Not seen yet** for the notes without a rating and **Seen before** for the rest, and **Pick one at random** opens one of those shown. **Pick another** on its page goes on from there.

**Review**, beside the stars on the page, sets a day to do it again: tomorrow, in 3 days, a week or a month, or any date. It suggests one from the stars: the less you know it, the sooner. It writes a task with that date under the note's Review heading, so the note stands under Review in its collection until you tick it, and on Home when the day is late or within a week. Press it again to move the day. A type has the button when it has both a practice rating and tasks with `remind: true`.

**Plan a day** and **Cooked today** are on a recipe's page. The first puts it on a day of the coming week, or any date: it is on the recipe's card, and on Home when the day is late or within a week. The second writes today's date under **Cooked** and ticks the plan that was for today or before; press it again to take the date back. Write beside the date what to do differently next time: `- 2026-12-20: less tamarind, better`. The card says how often you have cooked it, and once you have cooked something, **Sort by** has **Cooked longest ago**, for dishes you have forgotten about. Any type can have both: `plan: Cook it` on tasks with `remind: true`, and `count: true` on a log.

The sidebars, the row of tabs and the status bar share one colour, and tables and notes in the editor have the same paper, ink and type as the pages. "Use my theme's colours" in Kibako's settings turns all of it off and keeps your Obsidian theme.

### Journal

When Obsidian's own **Daily notes** (Settings → Core plugins) has made some, the sidebar has **Journal**: your days, newest first and by month, with what you wrote under each heading. Headings you left empty are not shown, and a long day ends with **Read the rest**. The **Heading** menu shows one heading by itself on all days, such as everything you learned; it has the `#` and `##` headings that are on more than one day, ten at most.

**Calendar**, beside that menu, shows a month next to the days, which stays in view while you read, and hides it again. Kibako remembers which. The days you wrote are filled in, and pressing one opens its note. Press any other and **Write this day’s note** makes it from your template, with that day's date and not today's. In a narrow pane and on a phone it is above the days. Weeks begin on the day Obsidian's language has them begin, and the arrow keys go from day to day.

It is for reading back. You write in the note as always: **Edit**, there when you point at a day (on a phone, the pencil beside it), opens it in the editor, at the heading when you are reading only one, and **Write today's note** opens today's or makes it from your template. The sidebar stays as it is, and Back returns to the Journal. Saved changes show up there right away. Checkboxes are ticked in the note, not here.

Kibako reads the folder and the date format from Daily notes' settings and changes nothing in the notes. They have no type, so assistants connected through a Kibako server don't see them.

### Inbox

A folder named `inbox` at the top of your vault, in capitals or not, is for what you wrote down and haven’t given a place yet. The sidebar has **Inbox** for it, with how many notes are in it, folders inside it included. Its page has them in one list, newest first, with enough of each to know it by, and **New note** starts one there. Changes your assistants suggest wait at the top of the same page, and the amber number in the sidebar is how many; see [Suggestions](#suggestions).

When you know where a note belongs, point at it and press **Move to…**: choose a category or a collection, and the note is kept with the ordinary notes there, or drag it to one in the sidebar. **Undo** in the message moves it back. After a move the next note in the list has the keyboard. **Turn into…** makes it a card instead and opens it, and changes only its properties, not its folder. On a phone, or in a narrow pane, both are behind the three dots beside the note. Drop a note on Inbox to put it back.

Make the folder to have an inbox, and delete it, or name it under “Folders to hide” in Kibako’s settings, to be without. Starting a **Note** makes a deleted one again. Inbox is then in the sidebar only while a suggestion waits. When the folder is a collection’s or a category’s, the notes are listed there instead.

### Scratchpad

"Kibako: Open scratchpad", in the command palette, opens one page for rough words and code that need no title and no place. Give it a hotkey in Obsidian's settings if you use it often, or pin the page to the sidebar as any other note. It is made the first time, and is there as you left it after that. When a tab has it already, that tab comes forward.

It is an ordinary note, `Scratchpad.md` at the top of your vault, so it is synced and backed up with the rest, and Obsidian's own search finds what is in it. Code has colours when its language is named after the three backticks. Obsidian's editor knows only the long names, such as `python`; with Kibako on, short ones such as `py`, `rs` and `kt` work in every note. Unless you pin it, Kibako lists it nowhere: not in the Inbox, in Other notes, in "Recently changed" or under **Linked from**. If you rename it or move it to a folder, it becomes a note like any other, and the command makes a new one.

When something in it turns out to be worth keeping, select it, right-click and choose **Move to Inbox**, or run "Kibako: Move selection to Inbox". It becomes a note there, named after its first words (“Untitled” when it is only code), and leaves the scratchpad. The inbox folder is made when there is none. It is not offered when the inbox is hidden, or is a collection’s or a category’s folder.

[Kibako AI](#assistants) can't find or change it. It gets the page only when you add it with `@`, or open it and press **Share**. Assistants on a server never see it, also when you paste a note with a type there. One that works in the vault folder itself can open any file, and is told to leave this one alone unless you name it.

### Other notes

The rest of your ordinary notes, the ones without a `kibako` property, have their own heading in the sidebar, **Other notes**, with your folders and loose notes under it, except those in the inbox and in a collection’s or a category’s folder, which are listed there. The heading opens a page of all of them, by folder, with their first line and when they changed; a folder opens a page of its own. A note opens in the editor as always, and they appear in Home's "Recently changed". Your templates folder is left out, and so is any folder you name under "Folders to hide" in Kibako's settings.

**Turn into…** makes one a recipe, a person or any other type. It is on the note's row, in the note's menu and in the command palette. It adds the `kibako` property and changes nothing else, and the note stays in its folder. If its headings don't fit the type, the note's page says which lines to fix. To undo it, delete the property.

Listing a note here shows it to nobody else: assistants connected through a Kibako server see only notes that have a type. Once you turn a note into one, they can see it. [Kibako AI](#assistants), in Obsidian itself, has the others too unless you turn that off.

## Notes

A note belongs to a type through its `kibako` property. Short values are properties; lists are `##` sections:

```markdown
---
kibako: recipe
cuisine: thai
servings: 2
---
## Ingredients
- 200 g rice noodles (soaked)

## Method
1. Soak the noodles.
```

Kibako notes open as pages, and you write in the page itself. Each change goes into the lines of the file it belongs to, and nothing else in the file moves.

- **Words and lists:** press a line and type. The section stays where it is and looks the same; the marks for bold, links and headings show only around the caret. The heading over a section is written in the same way. Give a section another heading, and it becomes one of your own, below those of the type; what the type does with it, such as reminding you of the dates in a list, stops, which Kibako tells you, and comes back with the old heading. **Enter** starts the next item, with its number, box or today's date; on an empty item it ends the list. In a block of code **Tab** and **Shift+Tab** move the line, or all lines you chose, in and out, **Enter** keeps the indent, and the code has the colours it has on the page. In the corner of a block are two buttons, also while you read (point at the block): one copies the code, the other wraps long lines in all code on this device. Without wrapping, a block with long lines is scrolled by itself. A table or a callout is markdown only while the caret is in it: press it to write there, and anywhere else to see it drawn again. A callout that folds opens and closes at its title and stays that way until you close Obsidian. The ``` around code and the dashes of a dividing line show in the same way. **@** and **[[** offer notes to link, and a picture can be pasted. It is saved while you pause and when you press **Esc** or anywhere else. Kibako AI is the exception: go there to ask about what you are writing, and it is saved but stays open where you were, until the note is changed from there.
- **The title** is the name of the file: change it and links follow. What a file's name can't have, such as a colon, is kept in a `title` property.
- **Values** such as a city, a number, tags or a status: press the value. Stars rate, a box ticks. Beside a web address is a pencil. On a picture at the top are **Change** and **Remove**.
- **Add detail**, under the title, has the values and sections the note has nothing for yet, and a heading of your own.

If the same words were changed somewhere else while you wrote, Kibako shows you both and asks which to keep. If a property says something its field can't be, such as `rating: loved it`, Kibako leaves it alone and says so. In cooking mode a press ticks instead, and those ticks are not saved. The pencil at the top of the pane still opens the whole note as markdown.

A long note with several headings lists them beside it, under **On this page**, when the pane is wide enough. Press one to go there; the one you are reading is marked.

**Linked from**, at the bottom of a page, lists the notes that link to it, ordinary ones included, with the words around each link. A `[[Priya Raman]]` in a recipe or a journal entry is enough; there is nothing to write on Priya's own note. Days of your journal are in a list of their own below it, **In your journal**, newest first, so that many of them don't hide the rest; it starts with five and **Show all** has the others. Notes in your templates folder and in the folders you hide are left out.

Type **@** and the start of a name in any note to make such a link: `@pri` offers Priya Raman, and choosing her writes the ordinary link `[[Priya Raman]]`. It finds people, places, recipes and every other note with a type, by any word of its name or by a nickname in its `aliases` property. Of the names that start with what you typed, those a type keeps above its list (`first`) come first. For something that has no note yet, write its name with a capital, such as `@Priya Shah`, choose **New note** and say what it is: the note is made and linked, and you stay where you are. If another plugin uses @, turn off "Link notes with @" in Kibako's settings.

## Types

Each `_types/<id>.md` holds one yaml block naming the fields and sections, plus prose about how to write that kind of note. They are `.md` rather than `.yaml` because Obsidian does not show yaml files. [The skill](../packages/vault/skill/SKILL.md) lists everything a type can say, and the starter types show it in use.

## Assistants

**Kibako AI**, in Obsidian's right sidebar, is a chat about what you have open. On a collection it gets the notes you see, as you have filtered them, with their short values; on a note it gets the note. Each page has a chat of its own, so what was said about one note is not mixed with another. It is there after the plugin starts for the first time, and "Kibako: Open AI chat" brings it back when you have closed it.

- It runs the Claude Code on your computer, signed in as you, so it counts towards your Claude usage. It needs Node too.
- It has Kibako's own tools: it can't run programs or open other files, and it has none of your Claude Code skills, settings or other MCP servers. It can also search the web and start subagents, unless you turn those off, see below. Additions are saved at once. Every other change waits, with Approve and Reject right in the chat, and so does a picture from the web, which would be loaded when you open the note.
- **Change notes directly**, in Kibako's settings, lets it make changes without asking; it is off until you turn it on. What it changes, and what it archives, is then saved at once, and the chat says **Changed** and the note's name. Nothing in Kibako undoes such a change, so keep a backup of your vault, or Obsidian's own File recovery. Deletions still wait, and so do changes that would leave a note empty, pictures from the web, notes with `always_know` ticked and notes whose properties can't be read. It counts from your next question.
- Ask it to wait for your approval, such as “suggest it first”, and it suggests the change instead, with that setting on or off. An addition then waits too. A new note can't wait: Claude shows you what it would write.
- What you have open, the notes that it reads and the files you attach go to Anthropic. The name in the box is what goes along with your question. Press it to leave it out; Claude can still find the note when it searches. Your ticked `always_know` memories go with every chat.
- It has your notes without a type too, such as days of the journal: it can find and read them, add to them, and make new ones, in the inbox unless you name a folder. It never gives a note a type. Your [scratchpad](#scratchpad), your templates and the **Folders to hide** in Kibako's settings are left out, so name a folder there to keep its notes without a type from it. Turn off **Use all notes** in the settings, and a note without a type goes only when you add it with `@`, or open it and press **Share** in the box, which holds for that chat. Either change counts from your next question, and stops an answer that is being written.
- A type can put buttons there, such as "Quiz me" for problems: see `ask` in [the skill](../packages/vault/skill/SKILL.md).
- The name beside the arrow is the model that answers. Press it for another, also in the middle of a chat. The list is Claude Code's own, so it has the models of your account, and new ones when Claude Code gets them. Larger models use more of your Claude usage.
- **A chat for each page.** Open another note or collection and the panel shows its last chat, or an empty one. Home, the Inbox and other pages that are not one note share a chat too. An answer goes on while you look at another page, with the questions behind it, and what you wrote in a box is there when you come back. A link in a chat opens the note and leaves the chat where it is, so you can go on reading; a line above the box then leads to that note's own. A chat goes with its note when you rename it. Chats from before this was so are with the note that their last question was about.
- **Web access** lets Claude search the web and open pages when an answer needs it. What was searched for and opened is said above the answer, also when a page could not be opened. The words of a search go to a search engine, and a page is opened from your computer. Claude is told to keep what is private in your notes out of its searches, but nothing checks that it does. It can open only an address that a search in this chat found or that you wrote or attached in a text or Office file, so that it can't send something from a note to a page of its own choosing.
- **Subagents** are for large questions, such as looking into each company in a list: Claude can start helpers that each look into a part at the same time and report to it. They read your notes, and the web when that is on, but save nothing. They use more of your Claude usage.
- Both are on. Turn either off for all chats in Kibako's settings, or for one chat with the **+** in the box. What you chose in a chat holds for it, also when you come back to it, and the box names it when it is not what the settings say, such as **No web access**: press that to undo it. A change doesn't stop an answer that is being written and counts from the next question.
- Type `@`, or press the **+** and **Notes or folders**, to add other notes and folders to a question. They go along while their name is in your words. A folder brings the notes in it and in the folders below it, except archived ones: all their text when it is small. When it is large, notes with a type go with their short values, as many of the others as fit go whole, the newest first, and the rest only by name. "In part" under your question says that something was left out; of a single long note only the first 40,000 characters go.
- Attach pictures, PDFs, Word, Excel and PowerPoint files (`.docx`, `.xlsx`, `.pptx`) and text files such as CSV: paste them, drop them anywhere on the panel, or press the **+** and **Pictures or files…**. They go with your next question, also without a word, and stay in the chat, so you can go on asking about them; in a chat with more than about 30 MB of files, Claude no longer has the oldest. Up to 20 files and 20 MB go with one question, with 1 MB of text at most, and of a long text the first 200,000 characters. Press one in the box to leave it out. A large picture is made smaller first, and a photo goes without the place it was taken. Of a Word, Excel or PowerPoint file only the text goes along: the words, tables and links, the speaker notes of slides, and the cells of every sheet, hidden ones too, with the first rows of a very long one. Pictures, charts and comments don't, and of a formula only its result goes, or the formula itself when the file has no result for it. Left out too are a Word file's footnotes, headers, footers and the numbers of its lists; save it as a PDF when those matter. One with a password or in the older format (`.doc`, `.xls`, `.ppt`) has to be saved anew first, and so does one from another program, such as Numbers. An attached file is not put in your vault, and Claude can't put it there; it can write what it says in a note.
- Type `/` for commands: the type's own buttons, `/new`, `/history`, `/model`, `/web` and `/subagents` to turn those on or off in this chat, and three of Claude Code's: `/compact` sums up a long chat to make room, `/context` says how full it is and `/usage` how much of your plan is used. Claude Code's other commands and your own skills are for work with files and programs, which this chat can't do, so they aren't there.
- Under the last answer are a button to copy it and one to ask again, about the same note as before. The new answer takes the place of the old one, and the arrows beside it go back and forth between them; your next question goes on from the one you see. **Ask again** is not there when something was saved or suggested, which would then be done twice.
- Enter sends and Shift+Enter starts a new line. The up arrow in an empty box brings your last question back, and Escape stops an answer.
- You can go on writing while it answers. What you send waits under **Up next** and goes when the answer is done, one question at a time, about what you had open when you sent it. **Send now** stops the answer and goes first, Escape stops it and goes on with the next one, and the up arrow takes the last one back into the box. After an answer that failed they wait until you ask again.
- Your last 100 chats are kept. The clock at the top of the panel lists them by their first question: press one to read it and go on with it, or the bin beside it to delete it, with **Undo** for ten seconds. Opening one from that list, or a new one, stops an answer that is being written in the chat you leave; its questions under **Up next** wait there.
- Chats stay on this computer and outside your vault, so they are not synced or backed up with your notes. Obsidian keeps the chats themselves, with the files you attached, and Claude Code keeps its own record of each chat in its folder (`~/.claude`), which is what it goes on with. Claude Code removes such records after 30 days unless you set it otherwise; a chat you go on with after that is sent to Claude again as text, its end when it is long, and without what was attached to it. Deleting a chat deletes both. In Kibako's settings you can delete all of them, or turn off **Keep chats**. What is said while it is off is written down nowhere, also not when you go on with an earlier chat; chats from before stay until you delete them.

It works on computers only, because phones can't run Claude Code. It has been used on a Mac. The code for Windows and Linux is there, but nobody has tried it on them yet. If it can't find Claude Code or Node, say where they are in Kibako's settings; that is kept on this computer only.

**Working in the vault folder** (Claude Code and similar): nothing to set up. The installed skill tells the assistant how to write notes and to run the checker:

```bash
node .claude/skills/kibako/check.mjs
```

It lists every line it could not read, dates that don't exist and photos that aren't there, and exits with an error if there are any. The same problems appear at the top of the note's page.

**Desktop apps** (Claude Desktop and similar) start a small server on your computer. Add this to the app's MCP settings, with your vault's path in both places. To let the app change notes directly, put `"--direct"` after the second path; the setting in Obsidian is for Kibako AI alone.

```json
{
  "mcpServers": {
    "kibako": {
      "command": "node",
      "args": ["/path/to/vault/.claude/skills/kibako/mcp.mjs", "/path/to/vault"]
    }
  }
}
```

**Phone and web apps** (claude.ai, ChatGPT) need a server they can reach. It reads and writes the vault's private GitHub repo; see [Hosting the server](#hosting-the-server).

Through either server an assistant sees only notes that have a type and are saved as UTF-8. It is told your ticked `always_know` memories, except archived ones, at the start of each conversation. New notes and additions are saved at once. Changes and deletions wait for you, unless you let it change notes directly, and then deletions still do. It can never set `always_know`.

## Suggestions

A change or deletion that waits is a file in `_suggestions/`. Approve or reject each one at the top of the [Inbox](#inbox). It shows three until you press **Show all**. Obsidian's status bar shows how many there are; click it, or run "Kibako: Review suggestions", to go there. If the lines it is about have changed since, or for a deletion anything in the note, it can't be approved, so newer words are never overwritten or deleted.

**See in note**, beside Approve and Reject, opens the note with the change in its place: what would go is struck through, and what would come is underlined. A block of code is there once, with a minus before each line that would go and a plus before each that would come. A suggestion of several lines looks like that in the Inbox and the chat too. Approve and Reject stay at the top while you scroll. With several changes to one note, the arrows there go from one to the next, and after you decide on one the next is shown. The cross leaves them for later. What the page doesn't show in full, such as a picture, a comment, where a link goes or a property the type doesn't know, is written out at the top too, and a picture from the web is not loaded until you approve it. While you look at a change the note can't be edited.

## Hosting the server

1. On GitHub, make a fine-grained token for the vault's repo alone, with **Contents: read and write**.
2. Build it with `pnpm --filter @app/vault-server build`. This makes `apps/vault-server/dist/server.mjs`, one file that runs on any Node 22 host, and a prebuilt Vercel deployment (`cd apps/vault-server && vercel deploy --prebuilt --prod`).
3. Set these on the host:

| Variable | What |
| --- | --- |
| `KIBAKO_URL` | The server's public address, such as `https://notes.example.com` |
| `KIBAKO_KEY` | What you type to connect an assistant: 32 characters or more, from `openssl rand -base64 32` |
| `VAULT_REPO` | `owner/name` |
| `GITHUB_TOKEN` | The token from step 1 |
| `KIBAKO_DIRECT` | Optional: `on` lets every assistant that connects change notes without asking you first; `off` otherwise. Deletions always wait |
| `VAULT_BRANCH` | Optional; the repo's default branch otherwise |
| `KIBAKO_REDIRECT_HOSTS` | Optional, comma separated: apps other than Claude and ChatGPT that may connect |

4. In the assistant, add a custom connector with the address `<KIBAKO_URL>/mcp`, and type the key when it asks.

Each write is one commit. Obsidian has to pull to show it and push for the assistant to see your edits; the Obsidian Git plugin can do both on a timer. Changing `KIBAKO_KEY` disconnects every assistant.

## Code

- `packages/vault` turns text into records and holds every rule about what an assistant may write. It has no file or Obsidian access (its `cli/` reads the disk).
- `packages/views` draws records as cards and pages, for the plugin. What a view may contain is in `packages/vault/src/view`, the only part of the vault they use.
- `apps/obsidian` is the plugin, `apps/vault-server` the two assistant servers.
