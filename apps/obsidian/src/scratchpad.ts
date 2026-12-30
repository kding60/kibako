// What of the scratchpad is worth keeping becomes a note of its own.
import { firstLine, INBOX } from "@core/vault";
import { type App, type Editor, type TFile, TFolder } from "obsidian";
import { isInbox } from "./other-notes.ts";
import { fileNameOf } from "./store.ts";

const LONGEST_NAME = 60;

/** Its first words, cut at a word; code and pictures alone have none. */
export function nameFor(text: string): string {
  const name = fileNameOf(/^\s*#{1,6}\s+(.+)/.exec(text)?.[1] ?? firstLine(text));
  // By character: an emoji cut in half is no name for a file.
  const letters = [...name];
  if (letters.length <= LONGEST_NAME) return name || "Untitled";
  const whole = letters
    .slice(0, LONGEST_NAME + 1)
    .join("")
    .replace(/\s+\S*$/, "");
  return [...whole].slice(0, LONGEST_NAME).join("").trim();
}

/** As it was written, indents included. A rule at the top would make what follows it the note's properties. */
const noteText = (words: string): string => {
  const text = words.replace(/^(?:[ \t]*\r?\n)+/, "").trimEnd();
  return `${text.startsWith("---") ? "\n" : ""}${text}\n`;
};

/** Most computers take "Buy figs" and "buy figs" for the same file. */
const alike = (name: string) => name.normalize("NFC").toLowerCase();

/** The note is there before its words leave the scratchpad, and they stay when they changed meanwhile. */
export async function keepSelection(
  { vault }: Pick<App, "vault">,
  editor: Pick<Editor, "getCursor" | "getRange" | "replaceRange">,
  {
    create,
    isListed,
    isOpen,
  }: {
    create: (path: string, text: string) => Promise<TFile | null>;
    /** Whether a note there is seen in the inbox: one named like a day of the journal is not. */
    isListed: (path: string) => boolean;
    /** Whether the editor still has the scratchpad in it. */
    isOpen: () => boolean;
  },
): Promise<{ file: TFile; moved: boolean }> {
  // With several carets, only what the last one chose.
  const from = editor.getCursor("from");
  const to = editor.getCursor("to");
  const words = editor.getRange(from, to);
  const there = vault.getRoot().children.find((f): f is TFolder => f instanceof TFolder && isInbox(f.name));
  const folder = there?.path ?? INBOX;
  if (!there) await vault.createFolder(folder);
  const name = nameFor(words);
  const taken = new Set(there?.children.map((f) => alike(f.name)));
  const free = (n: number): string => {
    const file = `${name}${n > 0 ? ` ${n}` : ""}.md`;
    return n < 1000 && (taken.has(alike(file)) || !isListed(`${folder}/${file}`)) ? free(n + 1) : file;
  };
  const file = await create(`${folder}/${free(0)}`, noteText(words));
  if (!file) throw new Error("the note could not be made.");
  const moved = isOpen() && editor.getRange(from, to) === words;
  if (moved) editor.replaceRange("", from, to);
  return { file, moved };
}
