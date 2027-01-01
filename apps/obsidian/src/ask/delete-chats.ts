import { Notice } from "obsidian";
import type { Chats } from "./chats.ts";
import { titleOf } from "./history.ts";

/** At once, with a way back for as long as the notice is there. */
export function deleteChats(chats: Chats, ids: readonly string[]): void {
  const gone = chats.remove(ids);
  const [first] = gone;
  if (!first) return;
  const what = gone.length > 1 ? `${gone.length} chats` : `“${titleOf(first, 40)}”`;
  const said = createFragment((el) => {
    el.appendText(`Deleted ${what} `);
    el.createEl("button", { text: "Undo" }).addEventListener("click", () => chats.putBack(gone));
  });
  new Notice(said, 10_000);
}
