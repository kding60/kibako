// The database of chats, with a made-up IndexedDB that does the work of each list in the order it was begun.
import { afterEach, expect, it, vi } from "vitest";
import { historyIn, type Kept } from "../src/ask/history.ts";

/** Lists by the name of their database. Each piece of work is done a while after it was begun. */
function madeUp() {
  const lists = new Map<string, Map<string, unknown>>();
  const last = new Map<string, Promise<void>>();
  const listOf = (name: string) => {
    const list = lists.get(name) ?? new Map<string, unknown>();
    lists.set(name, list);
    return list;
  };
  const begin = (name: string) => {
    const list = listOf(name);
    const steps: (() => void)[] = [];
    const work = {
      oncomplete: () => {},
      objectStore: () => ({
        put: (value: { id: string }, key?: string) => steps.push(() => list.set(key ?? value.id, value)),
        delete: (key: string) => steps.push(() => list.delete(key)),
      }),
      commit: () => {},
    };
    const done = (last.get(name) ?? Promise.resolve()).then(async () => {
      await new Promise((later) => setTimeout(later, 5));
      for (const step of steps) step();
      work.oncomplete();
    });
    last.set(name, done);
    return work;
  };
  const open = (name: string) => {
    const asked = { result: { transaction: () => begin(name) }, onsuccess: () => {} };
    setTimeout(() => asked.onsuccess());
    return asked;
  };
  return { lists, indexedDB: { open } };
}

afterEach(() => vi.unstubAllGlobals());

it("a chat that is put back while it is still being deleted has its files", async () => {
  const { lists, indexedDB } = madeUp();
  vi.stubGlobal("indexedDB", indexedDB);
  const history = historyIn("made-up");
  const files = [{ id: "menu", name: "Menu.pdf", kind: "pdf", isPart: false, file: new Blob(["x"]) }];
  const chat = { id: "one", turns: [{ asked: "What is it?", files }], queue: [] } as unknown as Kept;
  await history.put(chat);
  const kept = () => [...lists.values()].map((list) => [...list.keys()]);
  expect(kept()).toEqual([["one menu"], ["one"]]);
  await Promise.all([history.remove(["one"]), history.put(chat)]);
  expect(kept()).toEqual([["one menu"], ["one"]]);
  await history.remove(["one"]);
  expect(kept()).toEqual([[], []]);
});
