import { Notice } from "obsidian";
import type { Asking } from "./asking.ts";
import { titleOf } from "./history.ts";

/** At once, with a way back for as long as the notice is there. `words`: what is in the box, when that is known. */
export function deleteChats(asking: Asking, ids: readonly string[], words?: string): void {
  const gone = asking.remove(ids, words);
  const [first] = gone;
  if (!first) return;
  const what = gone.length > 1 ? `${gone.length} chats` : `“${titleOf(first, 40)}”`;
  const said = createFragment((el) => {
    el.appendText(`Deleted ${what} `);
    el.createEl("button", { text: "Undo" }).addEventListener("click", () => asking.putBack(gone));
  });
  new Notice(said, 10_000);
}
