// Draws one collection or one note with the plugin's own components. Bundled for a browser by preview.ts.
import {
  firstLine,
  firstWords,
  headingWords,
  imageFinder,
  noteTypeOf,
  parseNote,
  parseTypeFile,
  partsOf,
  setProperty,
  setSection,
  typeIdAt,
  type VaultType,
  wordsAround,
} from "@core/vault";
import { type Look, readLook } from "@core/vault/view";
import type { ViewRecord } from "@core/views";
import type { App, TFile, WorkspaceLeaf } from "obsidian";
import { type ReactNode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { pinToggled, UNARRANGED } from "../../src/arrangement.ts";
import { Ask } from "../../src/ask/ask.tsx";
import { Chats } from "../../src/ask/chats.ts";
import type { Listener } from "../../src/ask/claude.ts";
import type { Kept as KeptChat } from "../../src/ask/history.ts";
import type { OpenNow } from "../../src/ask/open-now.ts";
import { named } from "../../src/ask/places.ts";
import { byCategory, placeOfNote } from "../../src/categories.ts";
import { CategoryView } from "../../src/category-view.tsx";
import { ChangeInNote } from "../../src/change-in-note.tsx";
import { commonHeadings, dayName, type Entry, entriesOf } from "../../src/daily-notes.ts";
import { HomeView } from "../../src/home-view.tsx";
import { InboxPage } from "../../src/inbox-page.tsx";
import { Journal } from "../../src/journal.tsx";
import { linkOffers } from "../../src/link-offers.ts";
import { InJournal, LinkedFrom } from "../../src/linked-from.tsx";
import { NoteList, OtherView } from "../../src/other-view.tsx";
import { Sidebar } from "../../src/sidebar-view.tsx";
import { type Day, type LoadedNote, Store, type WaitingSuggestion } from "../../src/store.ts";
import { Collection, type Host, NotePage, noteHref, Root } from "../../src/ui.tsx";

export interface Vault {
  /** Where the vault's files are, as an address. */
  base: string;
  texts: [path: string, text: string][];
  others: string[];
}

declare global {
  interface Window {
    /** `what`: a type ("recipe") and how to see it ("recipe:list+compact"), a note's path, "journal", "journal:" and a heading or "journal:calendar", "home", "category:" and its name, "other", "sidebar" or "inbox" (":2": that many suggestions wait; "inbox:2+nofolder", "sidebar:0+pinned", "sidebar:0+home" while Home is open). */
    draw: (vault: Vault, what: string) => Promise<void>;
    written: () => string;
  }
}

/** What links to a note under its page, by the file's name: Obsidian's index is not here. */
function Linking({
  host,
  vault,
  notes,
  own,
}: {
  host: Host;
  vault: Vault;
  notes: LoadedNote[];
  own: string;
}) {
  const link = new RegExp(`\\[\\[${fileOf(own).basename}(?:\\|[^\\]]*)?\\]\\]`);
  const all = vault.texts.flatMap(([path, text]) => {
    const line =
      path === own || path.startsWith("_") ? undefined : text.split("\n").find((l) => link.test(l));
    const words = line && wordsAround(line, link.exec(line)?.[0] ?? "");
    return words === undefined
      ? []
      : [
          {
            file: fileOf(path) as TFile,
            date: dayName(path, "journal"),
            words,
            note: notes.find((n) => n.record.id === path) ?? null,
          },
        ];
  });
  const others = all.filter((l) => l.date === null);
  const days = all.flatMap(({ file, date, words }) => (date ? [{ day: { file, date }, words }] : []));
  return (
    <>
      <LinkedFrom host={host} items={others} total={others.length} showAll={() => {}} />
      <InJournal items={days} total={days.length} showAll={() => {}} />
    </>
  );
}

/** The made-up daily notes, as the Journal draws them. */
async function drawJournal(host: Host, vault: Vault, chosen: string | null): Promise<ReactNode> {
  const days = vault.texts
    .flatMap(([path, text]) => {
      const date = dayName(path, "journal");
      return date ? [{ file: { path }, date, text }] : [];
    })
    .sort((a, b) => b.date.localeCompare(a.date));
  const headings = commonHeadings(
    days.map((d) => [...d.text.matchAll(/^##? (.+)$/gm)].map((m) => headingWords(m[1] ?? ""))),
  );
  const found = await entriesOf(days, chosen, 30, async (d) => partsOf(d.text));
  return (
    <Journal
      host={host}
      entries={found.entries as unknown as Entry<Day>[]}
      more={found.more}
      headings={headings}
      heading={chosen}
      choose={() => {}}
      showMore={() => {}}
      month={{
        month: "2026-12",
        firstWeekday: 1,
        written: new Map(days.map((d) => [d.date, d.file as unknown as TFile])),
      }}
      showMonth={() => {}}
    />
  );
}

const fileOf = (path: string) => ({
  path,
  basename: path.replace(/^.*\/|\.md$/g, ""),
  stat: { mtime: Date.now() - 86_400_000 },
});

/** The made-up notes without a type in this one's folder. */
function besides(vault: Vault, types: VaultType[], own: VaultType) {
  return vault.texts.flatMap(([path, text]) => {
    if (path.startsWith("_") || noteTypeOf(text) !== null || dayName(path, "journal")) return [];
    const place = placeOfNote(path, types);
    if (!place || !("type" in place) || place.type !== own) return [];
    return [{ file: fileOf(path) as TFile, line: firstLine(text), archived: false }];
  });
}

/** As many as wanted, made up: an edit, a long one, a deletion, then the same again. */
function suggested(count: number): WaitingSuggestion[] {
  const kinds: Omit<WaitingSuggestion, "file" | "made">[] = [
    {
      note: "people/Priya Raman.md",
      from: "ChatGPT",
      why: "You said she and Mira moved to Bath last weekend.",
      change: { before: 'location: "Bristol, UK"', after: 'location: "Bath, UK"' },
    },
    {
      note: "memory/The boiler loses pressure in cold weather.md",
      from: "Claude",
      why: "You said the engineer wants it at 1.2 bar, not 1.5.",
      change: {
        before: "Top it up to 1.5 bar.",
        after:
          "Top it up to 1.2 bar.\nClose both valves again afterwards.\nCall the engineer if it drops twice in a week.",
      },
    },
    { note: "cooking/Kimchi Fried Rice.md", from: "Claude", why: "You have two of these." },
  ];
  return Array.from({ length: count }, (_, i) => ({
    ...(kinds[i % kinds.length] as (typeof kinds)[number]),
    file: `_suggestions/${i}.md`,
    made: new Date(2026, 11, 20, 9 + i).toISOString(),
  }));
}

/** What is suggested in one note, by what it shows. */
const CHANGES: Record<string, [note: string, ...[before: string, after: string][]]> = {
  value: [
    "people/Priya Raman.md",
    ['location: "Bristol, UK"', 'location: "Bath, UK"'],
    ["- [ ] Ultra-light running vest", "- [ ] Ultra-light running vest\n- [ ] Trail map of the Mendips"],
  ],
  words: [
    "memory/The boiler loses pressure in cold weather.md",
    [
      "Top it up to 1.5 bar.",
      "Top it up to 1.2 bar.\nClose both valves again afterwards.\nCall the engineer if it drops twice in a week.",
    ],
  ],
  list: [
    "cooking/Beef Pho.md",
    [
      "- 1 onion (halved)\n- 1 thumb ginger (halved lengthways)\n- 4 star anise\n- 1 cinnamon stick",
      "- 2 onions (halved)\n- 1 thumb ginger (halved lengthways)\n- 4 star anise\n- 2 cloves",
    ],
  ],
  plain: [
    "Things to borrow.md",
    [
      "Tom: ladder, long drill bits. Hannah: tent, the good cool box.",
      "Tom: ladder, long drill bits, sander. Hannah: tent.\n\n| Who | What |\n| --- | --- |\n| Sam | Van |",
    ],
  ],
  picture: [
    "cooking/Beef Pho.md",
    ['rating: 4\nbookmarked: true\nphoto: "[[Beef Pho.webp]]"', "rating: 5\nbookmarked: true\nsource: Mum"],
  ],
  label: [
    "cooking/Beef Pho.md",
    [
      "cuisine: Vietnamese\ntags: [soup, weekend, batch-cooking]",
      "cuisine: Thai\ntags: [soup, weekend]\nsource: https://example.com/pho",
    ],
  ],
  code: [
    "study/patterns/Backtracking.md",
    [
      "        for i, item in enumerate(items):\n            if i in used:\n                continue\n            used.add(i)  # choose\n            path.append(item)\n            extend()  # explore\n            path.pop()  # undo\n            used.remove(i)",
      "        for i, item in enumerate(items):\n            if i in taken:\n                continue\n            taken.add(i)  # choose\n            path.append(item)\n            extend()  # explore\n            path.pop()  # undo\n            taken.discard(i)",
    ],
  ],
  old: ["people/Priya Raman.md", ['location: "Leeds, UK"', 'location: "Bath, UK"']],
};

/** A suggestion marked in its note. It can be looked at, not decided. */
async function drawChange(host: Host, vault: Vault, types: VaultType[], what: string): Promise<ReactNode> {
  const [note, ...changes] = CHANGES[what] ?? CHANGES.value ?? [""];
  const find = imageFinder(vault.others);
  const store = new Store({
    vault: {
      cachedRead: async () => vault.texts.find(([path]) => path === note)?.[1] ?? "",
      getResourcePath: ({ path }: TFile) => vault.base + encodeURI(path),
    },
    metadataCache: {
      getFirstLinkpathDest: (target: string, from: string) => {
        const [path] = find(target, from);
        return path ? fileOf(path) : null;
      },
    },
  } as unknown as App);
  store.types = new Map(types.map((t) => [t.id, t]));
  const all = changes.map(
    ([before, after], n): WaitingSuggestion => ({
      note,
      from: n === 0 ? "ChatGPT" : "Claude",
      why: "You said so this morning.",
      change: { before, after },
      file: `_suggestions/${n}.md`,
      made: new Date(2026, 11, 20, 9 + n).toISOString(),
    }),
  );
  const [item] = all;
  if (!item) return null;
  return (
    <ChangeInNote
      host={host}
      item={item}
      all={all}
      note={await store.compare(fileOf(note) as TFile, item)}
      show={() => {}}
      onDecided={() => {}}
    />
  );
}

/** The inbox of the made-up vault. A suggestion that is decided goes, but no note changes. */
function InboxPreview({ host, vault, words }: { host: Host; vault: Vault; words: string[] }) {
  const [suggestions, setSuggestions] = useState(() => suggested(Number(words[0] ?? 0)));
  const folder = words.includes("nofolder") ? null : "inbox";
  const rows = vault.texts.flatMap(([path, text]) =>
    folder && path.startsWith("inbox/")
      ? [{ file: fileOf(path) as TFile, line: firstWords(text), archived: false }]
      : [],
  );
  const decide = async (item: WaitingSuggestion) => {
    setSuggestions((left) => left.filter((s) => s !== item));
    return { ok: true };
  };
  const store = { ...host.store, suggestions, typeAt: () => undefined, approve: decide, reject: decide };
  return (
    <InboxPage
      host={{ ...host, store } as unknown as Host}
      folder={folder}
      list={{ rows, count: rows.length, archived: 0 }}
      showAll={() => {}}
    />
  );
}

/** The made-up vault as the sidebar, Home and the pages of a category and of other notes ask for it. */
function storeOver(vault: Vault, types: VaultType[], notes: LoadedNote[], waiting: number) {
  const files = vault.texts
    .filter(([path]) => !path.startsWith("_"))
    .map(([path, text]) => ({ ...fileOf(path), id: noteTypeOf(text) }));
  const collections = [...types]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((type) => ({ type, files: files.filter((f) => f.id === type.id), archived: [] }));
  const others = files.filter(
    (f) => !types.some((t) => t.id === f.id) && dayName(f.path, "journal") === null,
  );
  const textOf = new Map(vault.texts);
  const typeOf = (path: string) => notes.find((n) => n.record.id === path)?.type;
  return {
    suggestions: suggested(waiting),
    types: new Map(types.map((t) => [t.id, t])),
    typesByName: () => collections.map((c) => c.type),
    typeAt: typeOf,
    collections: () => collections,
    days: () => files.filter((f) => dayName(f.path, "journal")),
    listing: () => byCategory(collections, others),
    inboxFolder: () => (others.some((f) => f.path.startsWith("inbox/")) ? "inbox" : null),
    ordinaryNotes: () => files.filter((f) => !typeOf(f.path)),
    scratchpad: () => null,
    notesBeside: () => [],
    isArchived: () => false,
    listNameOf: () => "Notes",
    lineOf: async (file: TFile) => firstLine(textOf.get(file.path) ?? ""),
    readAll: async (some: TFile[]) => some.flatMap((f) => notes.find((n) => n.record.id === f.path) ?? []),
  };
}

/** A page that is not about one note, as its own view draws it. */
async function drawPage(view: HomeView | CategoryView | OtherView, host: Host): Promise<ReactNode> {
  return (view as unknown as { draw: (host: Host) => Promise<ReactNode> }).draw(host);
}

/** Notes of a few kinds, as the person would have pinned them. */
const PINS = ["study/patterns/Backtracking.md", "cooking/Beef Pho.md", "Things to borrow.md"];

const MODELS = [
  { id: "default", name: "Default", about: "Opus 5.6 · For complex work and everyday tasks" },
  { id: "opus", name: "Opus 5.6", about: "For complex work and everyday tasks" },
  { id: "sonnet", name: "Sonnet 5.6", about: "Most efficient for simpler tasks" },
  { id: "haiku", name: "Haiku 5.5", about: "Fastest for quick answers" },
];

const PLACES = named(
  [
    ["folder", "study/problems", "8 notes", "folder"],
    ["note", "study/problems/Koko Eating Bananas.md", "Problems", "code"],
    ["folder", "cooking", "6 notes", "folder"],
    ["note", "cooking/Beef Pho.md", "Recipes", "chef-hat"],
    ["note", "journal/2026-12-23.md", "journal", "file-text"],
    ["note", "study/problems/Longest Substring Without Repeating Characters.md", "Problems", "code"],
  ].map(([kind, path = "", about = "", icon = ""], at) => ({
    kind: kind as "note" | "folder",
    path,
    about,
    icon,
    also: [],
    archived: false,
    changed: -at,
  })),
);

const EARLIER: KeptChat[] = [
  ["What can I cook tonight with what is in season, in half an hour and without the oven?", 0.2],
  ["Quiz me on this problem. Don't show the solution or hint at it before I have tried.", 1, "LRU Cache"],
  ["Who did I meet in Lisbon?", 6],
  [
    "Compare @Dune with the other science fiction I have read, and say which one I should read again first",
    40,
  ],
  ["Save this recipe", 400],
].map(([asked, days, about = ""], n) => ({
  id: String(n),
  changed: Date.now() - Number(days) * 86_400_000,
  session: null,
  turns: [
    {
      id: 0,
      asked: String(asked),
      again: false,
      about: String(about),
      parts: [],
      wrote: false,
      state: "done",
    },
  ],
  isWhole: false,
  shown: [],
  decisions: [],
  about: null,
  queue: [],
}));

/** A drawing that somebody took a picture of. */
const CARD =
  '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600"><rect width="900" height="600" fill="#f3ead7"/><g fill="none" stroke="#35506b" stroke-width="9"><path d="M90 170h720M90 170v120h720V170M270 170v120M450 170v120M630 170v120"/><path d="M180 300c40 150 330 150 370 10"/></g><g fill="#35506b" font-family="sans-serif" font-size="64"><text x="155" y="252">2</text><text x="340" y="252">7</text><text x="510" y="252">11</text><text x="690" y="252">15</text><text x="280" y="500">seen: {2: 0}</text></g></svg>';

/** Kibako AI: "ask" before a question, "ask:left" with a note left out, "ask:busy" while it reads, "ask:queue" with two questions waiting, "ask:chat" with one answered and one change waiting, "ask:again" with another answer in the place of the first, "ask:failed", "ask:files" with files in the box, "ask:sent" with files that went along, "ask:other" in the chat of another page and with the web turned off, "ask:past" with a list of earlier chats, "ask:none" with none yet, "ask:off" when none are kept, and "ask:/", "ask:/model ", "ask:@" or anything else that begins so and is written in the box. */
async function drawAsk(host: Host, vault: Vault, types: VaultType[], words: string): Promise<ReactNode> {
  const title = words === "left" ? "Longest Substring Without Repeating Characters" : "Two Sum";
  const path = `study/problems/${title}.md`;
  const own = types.find((t) => t.id === noteTypeOf(new Map(vault.texts).get(path) ?? ""));
  if (!own) throw new Error(`${path} is not in the made-up vault`);
  const open: OpenNow = { kind: "note", path, title, type: own };
  let to: Listener = { line: () => {}, gone: () => {} };
  const chats = new Chats({
    openNow: () => open,
    mayHave: () => true,
    inWords: async () => ({ words: "", about: open.title }),
    places: () => PLACES,
    placeInWords: async ({ name }) => ({ words: "", about: name }),
    waits: async () => true,
    model: () => "sonnet",
    models: () => MODELS,
    keepModels: () => {},
    keepModel: () => {},
    refused: () => {},
    openAt: () => open,
    recalls: () => false,
    forget: () => {},
    keeps: () => words !== "off",
    history: { all: async () => EARLIER, put: async () => {}, remove: async () => {} },
    powers: () => ({ web: true, subagents: true }),
    connect: async (listener) => {
      to = listener;
      return { send: () => {}, run: () => {}, stop: () => {}, use: () => {}, close: () => {} };
    },
  });
  const asking = chats.shown;
  const say = (text: string) =>
    to.line({ type: "assistant", message: { content: [{ type: "text", text }] } });
  const call = (name: string, input: object, text: string) => {
    const id = `${name} ${JSON.stringify(input)}`;
    const use = { type: "tool_use", id, name: `mcp__kibako__${name}`, input };
    to.line({ type: "assistant", message: { content: [use] } });
    to.line({
      type: "user",
      message: { content: [{ type: "tool_result", tool_use_id: id, content: text }] },
    });
  };
  let suggestions: WaitingSuggestion[] = [];
  // "ask:@cooking/ @Beef Pho …": chosen already.
  for (const place of PLACES) if (words.includes(`@${place.name}`)) asking.pick(place);
  const attach = (...names: string[]) =>
    asking.attach(
      names.map((name) =>
        name.endsWith(".jpg")
          ? new File([CARD], name, { type: "image/svg+xml" })
          : new File([name.endsWith(".pdf") ? "%PDF-1.4" : "day,km\n"], name),
      ),
      (why) => console.error(why),
    );
  if (words === "left") asking.share(open, false);
  else if (words === "files") await attach("card.jpg", "Handout, week 4.pdf", "runs.csv");
  else if (words === "sent") {
    await attach("card.jpg");
    await asking.ask("Is this the same idea?");
    say("Yes: your drawing keeps what was seen in a map, as [[Two Sum]] does.");
    to.line({ type: "result", is_error: false });
    await attach("card.jpg", "second.jpg", "Handout, week 4, with the answers to all of the exercises.pdf");
    await asking.ask("");
    say("The handout has two more of these.");
    await attach("runs.csv");
    await asking.say("And what does this say?");
  } else if (words === "web" || words === "helpers") {
    const use = (id: string, name: string, input: object, parent: string | null = null) =>
      to.line({
        type: "assistant",
        parent_tool_use_id: parent,
        message: { content: [{ type: "tool_use", id, name, input }] },
      });
    const back = (id: string, parent: string | null = null) =>
      to.line({
        type: "user",
        parent_tool_use_id: parent,
        message: { content: [{ type: "tool_result", tool_use_id: id, content: "" }] },
      });
    await asking.ask("How do other people explain this one? Compare a few.");
    const tasks = ["Find written explanations", "Find videos", "Read my own notes on it"];
    for (const task of tasks) use(task, "Agent", { description: task });
    for (const query of ["two sum explained", "two sum hash map", "two sum video"]) {
      use(query, "WebSearch", { query }, tasks[0]);
      back(query, tasks[0]);
    }
    for (const url of ["https://en.wikipedia.org/wiki/Subset_sum_problem", "https://example.com/two-sum"]) {
      use(url, "WebFetch", { url }, tasks[1]);
      back(url, tasks[1]);
    }
    if (words === "web") {
      for (const task of tasks) back(task);
      say(
        "Most start from the slow way and then keep what was seen in a map, as you do. [Subset sum](https://en.wikipedia.org/wiki/Subset_sum_problem) is the harder problem behind it.",
      );
      to.line({ type: "result", is_error: false });
    }
  } else if (words === "other") {
    await asking.ask("What does it have in common with Koko Eating Bananas?");
    say("Both look for one value that fits, but [[Koko Eating Bananas]] searches over the *answer*.");
    to.line({ type: "result", is_error: false });
    asking.allow("web", false);
    const title = "Koko Eating Bananas";
    const next: OpenNow = { ...open, path: `study/problems/${title}.md`, title };
    chats.follow();
    chats.goTo(next);
    return <Ask host={host} chats={chats} open={next} />;
  } else if (words === "failed") {
    await asking.ask("Quiz me on this problem.");
    to.line({ type: "result", is_error: true, result: "Not logged in · Please run /login" });
  } else if (words === "busy") {
    await asking.ask("What does it have in common with Koko Eating Bananas?");
    const input = { path: "study/problems/Koko Eating Bananas.md" };
    const use = { type: "tool_use", id: "1", name: "mcp__kibako__read_note", input };
    to.line({ type: "assistant", message: { content: [use] } });
  } else if (words === "past") {
    await chats.restore();
    await asking.ask("Which of these should I practise next?");
    to.line({ type: "result", is_error: false });
  } else if (words === "queue") {
    await asking.ask("What does it have in common with Koko Eating Bananas?");
    say("Both look for one value that fits, but [[Koko Eating Bananas]] searches over the *answer*.");
    await asking.say("Which one should I do first?");
    await asking.say("Then quiz me on that one, without showing me the key idea before I have tried.");
  } else if (words === "chat" || words === "again") {
    await asking.ask("Which of these should I practise next?");
    call("search_notes", { query: "review" }, "");
    call("read_note", { path: "study/problems/Koko Eating Bananas.md" }, "");
    call("read_note", { path: "study/problems/LRU Cache.md" }, "");
    say(
      "**[[Koko Eating Bananas]]**: you know it less well, and its pattern comes back in two others.\n\n1. Say what you search *over*\n2. Write `can_finish(speed)`\n   - what makes it true?\n\n| Problem | Known |\n|---|---|\n| [[Two Sum]] | 5 |\n| [[LRU Cache]] | 2 |\n\n```py\ndef can_finish(speed):\n    return sum(-(-p // speed) for p in piles) <= h\n```",
    );
    to.line({ type: "result", is_error: false });
    if (words === "again") {
      await asking.askAgain();
      call("search_notes", { query: "graph" }, "");
      say("**[[Course Schedule]]**: you haven’t rated it yet, and it is the only one on ordering a graph.");
      to.line({ type: "result", is_error: false });
      return <Ask host={host} chats={chats} open={open} />;
    }
    await asking.ask("Log that I did it today, and make it 4 stars.");
    call("change_note", { path }, `Saved ${path}.`);
    call(
      "change_note",
      { path, new_text: "4" },
      "Not changed yet: it changes what is already there, so it waits for the user in _suggestions/ask.md. ",
    );
    say("Logged today’s attempt. The rating waits for you below.");
    to.line({ type: "result", is_error: false });
    suggestions = [
      {
        file: "_suggestions/ask.md",
        note: path,
        from: "Claude",
        made: new Date(Date.now() + 1000).toISOString(),
        why: "You asked for 4 stars.",
        change: { before: "familiarity: 5", after: "familiarity: 4" },
      },
    ];
  }
  if (words === "code") {
    await asking.ask("Suggest a clearer name for what was used.");
    call(
      "change_note",
      { path: CHANGES.code?.[0] },
      "Not changed yet: it waits for the user in _suggestions/ask.md. ",
    );
    say("The new name waits for you below.");
    to.line({ type: "result", is_error: false });
    const [note, [before, after] = ["", ""]] = CHANGES.code as [string, [string, string]];
    const made = new Date(Date.now() + 1000).toISOString();
    const change = { before, after };
    suggestions = [{ file: "_suggestions/ask.md", note, from: "Claude", made, change, language: "py" }];
  }
  const store = { ...host.store, suggestions, typeAt: () => own };
  return (
    <Ask host={{ ...host, store, openSettings: () => {} } as unknown as Host} chats={chats} open={open} />
  );
}

/** The sidebar over the made-up vault; what is moved or closed stays so until the page goes. */
function SidebarPreview({ host, words }: { host: Host; words: string[] }) {
  const [sidebar, arrangeSidebar] = useState(() =>
    words.includes("pinned") ? PINS.reduce(pinToggled, UNARRANGED) : UNARRANGED,
  );
  const current = words.includes("home") ? "home" : "type:idea";
  const shown = { ...host, sidebar, arrangeSidebar, current } as unknown as Host;
  return (
    <div
      className="workspace-leaf-content"
      data-type="kibako-sidebar"
      // Obsidian's own surface, which the sidebar stands on.
      style={{ background: "var(--kibako-rail-surface)" }}
    >
      <Root host={shown} path="">
        <Sidebar host={shown} />
      </Root>
    </div>
  );
}

/** A collection with what was chosen under Display; "display" opens that menu. */
function CollectionPreview(props: {
  host: Host;
  own: VaultType;
  notes: LoadedNote[];
  beside: ReturnType<typeof besides>;
  words: string[];
}) {
  const { host, own, notes, beside, words } = props;
  const said = (...some: string[]) => some.find((word) => words.includes(word));
  const [look, onLook] = useState<Look>(() =>
    readLook(
      (key) =>
        ({
          layout: said("cards", "list", "table"),
          cardSize: said("small", "large"),
          rowSpacing: said("compact"),
          pictures: !words.includes("bare"),
        })[key],
    ),
  );
  useEffect(() => {
    if (words.includes("display")) document.querySelector<HTMLElement>("[aria-haspopup=dialog]")?.click();
  }, [words]);
  return (
    <Collection
      host={host}
      groups={[{ heading: null, notes }]}
      skipped={0}
      own={own}
      // As in a tab of its own, where these stand in for Obsidian's bar.
      bar={{
        search: () => {},
        others: [
          { name: "Table", open: () => {} },
          { name: "Filter bar", open: () => {} },
        ],
      }}
      look={look}
      onLook={onLook}
    >
      {beside.length > 0 ? (
        <NoteList
          host={host}
          title="Notes"
          list={{ rows: beside, count: beside.length, archived: 0 }}
          showAll={() => {}}
        />
      ) : null}
    </Collection>
  );
}

/** What is changed on a note's page is kept until the page goes, by the same rules as in a vault. */
function keep(vault: Vault, notes: LoadedNote[]) {
  const texts = new Map(vault.texts);
  const drawn = new Set<(note: LoadedNote) => void>();
  const reread = (note: LoadedNote, text: string, path = note.record.id): LoadedNote => {
    texts.set(path, text);
    const photo = Object.values(note.record.data).find((v) => typeof v === "object" && v && "src" in v);
    const parsed = parseNote(note.type, text, {
      fileName: fileOf(path).basename,
      resolveImage: () => (photo as { src: string } | undefined) ?? null,
    });
    return {
      ...parsed,
      type: note.type,
      record: { ...note.record, id: path, title: parsed.title, data: parsed.data },
    };
  };
  let current: LoadedNote | null = null;
  const show = (note: LoadedNote) => {
    current = note;
    // As long after as Obsidian says that a file changed.
    setTimeout(() => {
      for (const draw of drawn) draw(note);
    }, 60);
  };
  const store = {
    patch: async (record: ViewRecord, ref: string, value: unknown) => {
      if (!current) return { ok: false, message: "Not here." };
      const result = setProperty(current.type, texts.get(record.id) ?? "", ref.slice(5), value);
      if (result.ok) show(reread(current, result.text));
      return result;
    },
    write: async (record: ViewRecord, ref: string, was: string, words: string) => {
      if (!current) return { ok: false, message: "Not here." };
      const result = setSection(current.type, texts.get(record.id) ?? "", ref.slice(5), was, words);
      if (!result.ok)
        return { ...result, now: result.now && { ...result.now, field: `data.${result.now.field}` } };
      const note = reread(current, result.text);
      show(note);
      return { ok: true, field: `data.${result.field}`, words: result.words, note };
    },
    attach: async () => ({ ok: false, message: "Nothing is kept here." }),
    rename: async (record: ViewRecord, title: string) => {
      if (current)
        show(reread(current, texts.get(record.id) ?? "", record.id.replace(/[^/]*$/, `${title}.md`)));
      return { ok: true };
    },
  };
  const app = {
    vault: { getMarkdownFiles: () => [] },
    fileManager: { generateMarkdownLink: (file: TFile) => `[[${file.basename}]]` },
  };
  const linkable = () =>
    notes.map((n) => ({
      file: fileOf(n.record.id),
      type: n.type,
      titles: [n.title],
      aliases: [],
      archived: false,
      first: false,
    }));
  const offer = linkOffers(app as unknown as App, { ready: true, linkable } as unknown as Store, () => true);
  /** What the file says now, for a test of what was written. */
  window.written = () => (current ? (texts.get(current.record.id) ?? "") : "");
  return {
    store,
    offer,
    drawn,
    start: (note: LoadedNote) => {
      current ??= note;
    },
  };
}

function Kept({
  saved,
  first,
  children,
}: {
  saved: ReturnType<typeof keep>;
  first: LoadedNote;
  children: (note: LoadedNote) => ReactNode;
}) {
  const [note, setNote] = useState(first);
  useEffect(() => {
    saved.start(first);
    saved.drawn.add(setNote);
    return () => void saved.drawn.delete(setNote);
  }, [saved, first]);
  return children(note);
}

window.draw = async (vault, what) => {
  const types = vault.texts.flatMap(([path, text]) => {
    const id = typeIdAt(path);
    const type = id && parseTypeFile(id, text).type;
    return type ? [type] : [];
  });
  const find = imageFinder(vault.others);
  const notes = vault.texts.flatMap(([path, text]): LoadedNote[] => {
    const type = types.find((t) => t.id === noteTypeOf(text));
    if (!type || typeIdAt(path)) return [];
    const parsed = parseNote(type, text, {
      fileName: path.replace(/^.*\/|\.md$/g, ""),
      resolveImage: (target) => {
        const [file] = find(target, path);
        return file ? { src: vault.base + encodeURI(file) } : null;
      },
    });
    const record = { id: path, type: type.id, title: parsed.title, data: parsed.data };
    return [{ ...parsed, type, record }];
  });
  const [page, chosen = null] = what.split(":");
  const own = types.find((t) => t.id === page);
  const note = notes.find((n) => n.record.id === what);
  if (
    !own &&
    !note &&
    !["journal", "sidebar", "inbox", "home", "category", "other", "ask", "change"].includes(page ?? "")
  )
    throw new Error(`"${what}" is not a type, nor the path of a note that has one`);

  const nothing = () => {};
  const saved = keep(vault, notes);
  const kept = new Map<string, unknown>();
  const host = {
    app: {
      loadLocalStorage: (key: string) => kept.get(key),
      saveLocalStorage: (key: string, value: unknown) => kept.set(key, value),
      workspace: { iterateAllLeaves: () => {} },
    },
    store: {
      suggestions: [],
      types: new Map(types.map((t) => [t.id, t])),
      collections: () =>
        own ? [{ type: own, files: notes.filter((n) => n.type === own), archived: [] }] : [],
      listNameOf: () => "Notes",
      ...saved.store,
    },
    offer: saved.offer,
    // As in Obsidian the buttons are enabled, but nothing here is saved.
    actions: { detailHref: noteHref, patchField: async () => ({ ok: true }) },
    newIn: nothing,
    browse: new Map(),
    matchTheme: false,
    sidebar: UNARRANGED,
  } as unknown as Host;
  const overAll = () => {
    const waiting = page === "category" ? 0 : Number.parseInt(chosen ?? "0", 10);
    const getFileByPath = (path: string) =>
      vault.texts.some(([at]) => at === path) ? (fileOf(path) as TFile) : null;
    return {
      ...host,
      app: { vault: { getFileByPath } },
      store: { ...host.store, ...storeOver(vault, types, notes, waiting) },
    } as unknown as Host;
  };
  const journal =
    page === "journal"
      ? await drawJournal(
          { ...host, calendarShown: chosen === "calendar" },
          vault,
          chosen === "calendar" ? null : chosen,
        )
      : null;
  const root = createRoot(document.getElementById("pane") as HTMLElement);
  if (page === "sidebar")
    return root.render(<SidebarPreview host={overAll()} words={chosen?.split("+") ?? []} />);
  if (page === "change") {
    const drawn = await drawChange(host, vault, types, chosen ?? "");
    return root.render(
      <Root host={host} path="">
        {drawn}
      </Root>,
    );
  }
  if (page === "ask") {
    const drawn = await drawAsk(host, vault, types, chosen ?? "");
    if (["past", "none", "off"].includes(chosen ?? ""))
      setTimeout(() => document.querySelector<HTMLElement>('[aria-label="Chats"]')?.click(), 50);
    if (/^[/@]/.test(chosen ?? ""))
      setTimeout(() => {
        const box = document.querySelector("textarea") as HTMLTextAreaElement;
        // Past React, which else thinks that it wrote this itself.
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(box, chosen);
        box.setSelectionRange(box.value.length, box.value.length);
        box.dispatchEvent(new Event("input", { bubbles: true }));
        box.focus();
      }, 50);
    return root.render(
      // Obsidian's own surface, which the panel stands on.
      <div
        className="workspace-leaf-content"
        data-type="kibako-ask"
        style={{ background: "var(--kibako-rail-surface)" }}
      >
        <Root host={host} path="">
          {drawn}
        </Root>
      </div>,
    );
  }
  if (page === "home" || page === "category" || page === "other") {
    const all = overAll();
    const leaf = null as unknown as WorkspaceLeaf;
    const still = async () => {};
    const view =
      page === "home"
        ? new HomeView(leaf, () => all)
        : page === "other"
          ? new OtherView(leaf, () => all, still)
          : new CategoryView(leaf, () => all, still);
    if (view instanceof CategoryView) view.category = chosen ?? "";
    const drawn = await drawPage(view, all);
    return root.render(
      <Root host={all} path="">
        {drawn}
      </Root>,
    );
  }
  root.render(
    <Root host={host} path={what}>
      {own ? (
        <CollectionPreview
          host={host}
          own={own}
          notes={notes.filter((n) => n.type === own)}
          beside={besides(vault, types, own)}
          words={chosen?.split("+") ?? []}
        />
      ) : note ? (
        <Kept saved={saved} first={note}>
          {(now) => (
            <NotePage key={now.record.id} host={host} note={now} edit={nothing}>
              <Linking host={host} vault={vault} notes={notes} own={note.record.id} />
            </NotePage>
          )}
        </Kept>
      ) : page === "inbox" ? (
        <InboxPreview host={host} vault={vault} words={chosen?.split("+") ?? []} />
      ) : (
        journal
      )}
    </Root>,
  );
};
