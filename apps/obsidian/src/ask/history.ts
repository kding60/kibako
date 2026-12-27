// The chats that were had, so that one can be read again and gone on with. Kept in this app on this computer
// (IndexedDB) and not in the vault, which may be synced or backed up to somewhere else.
import { type Turn, turnIsOver } from "./chat.ts";
import { commandIn } from "./commands.ts";
import type { Place } from "./places.ts";

export interface Kept {
  id: string;
  /** When its last question was asked. */
  changed: number;
  /** What Claude Code calls its own record of it; null when it has none. */
  session: string | null;
  /** That record has all that was said. Not when it was begun later, and nothing was told yet of what was before. */
  isWhole: boolean;
  turns: readonly Turn[];
  /** Which answer is shown of a question that was asked again. */
  shown: readonly (readonly [number, number])[];
  /** What was decided and not told yet. */
  decisions: readonly string[];
  /** What went along with the last question, to ask it again. */
  about: About | null;
  /** Asked while another was being answered, and not sent yet. */
  queue: readonly { asked: string; about: About }[];
}

/** What went along with a question: the path of what was open, and what was added. */
export interface About {
  open: string | null;
  places: readonly Place[];
}

export interface History {
  all: () => Promise<Kept[]>;
  put: (chat: Kept) => Promise<void>;
  remove: (ids: readonly string[]) => Promise<void>;
}

/** The oldest go when there are more. */
export const MOST = 100;

/** A chat with nothing but commands in it, such as how much was used, is not worth keeping. */
export const isWorthKeeping = (turns: readonly Turn[]): boolean =>
  turns.some(({ asked }) => commandIn(asked) === null);

const firstOf = ({ turns }: Pick<Kept, "turns">) =>
  turns.find(({ asked }) => commandIn(asked) === null) ?? turns[0];
/** Its first question, which can be a whole page that was pasted. */
export function titleOf(chat: Pick<Kept, "turns">, longest = 160): string {
  const title = firstOf(chat)?.asked.replace(/\s+/g, " ").trim() ?? "";
  return title.length > longest ? `${title.slice(0, longest - 1).trimEnd()}…` : title;
}
/** What its first question was about: a type's button asks the same of every note. */
export const topicOf = (chat: Pick<Kept, "turns">): string => firstOf(chat)?.about ?? "";

const dayOf = (at: Date) => Date.UTC(at.getFullYear(), at.getMonth(), at.getDate()) / 86_400_000;
/** "Today", "Yesterday", "Dec 20", and the year when it is another one. */
export function whenOf(changed: number, now = new Date()): string {
  const at = new Date(changed);
  const ago = dayOf(now) - dayOf(at);
  if (ago === 0) return "Today";
  if (ago === 1) return "Yesterday";
  const year = at.getFullYear() === now.getFullYear() ? {} : { year: "numeric" as const };
  return at.toLocaleDateString("en-US", { month: "short", day: "numeric", ...year });
}

/** Newest first. The first of two with the same id is the one that counts. */
export const inOrder = (chats: readonly Kept[]): Kept[] => {
  const byId = new Map<string, Kept>();
  for (const chat of chats) if (!byId.has(chat.id)) byId.set(chat.id, chat);
  return [...byId.values()].sort((a, b) => b.changed - a.changed);
};

/** As it is when nothing answers any more: the window may have been closed in the middle of an answer. */
export const asLeft = (turns: readonly Turn[]): Turn[] => turns.map(turnIsOver);

const CHATS = "chats";

export function historyIn(name: string): History {
  let opening: Promise<IDBDatabase> | null = null;
  const opened = () => {
    opening ??= new Promise<IDBDatabase>((done, failed) => {
      const asked = indexedDB.open(name, 1);
      asked.onupgradeneeded = () => asked.result.createObjectStore(CHATS, { keyPath: "id" });
      asked.onsuccess = () => done(asked.result);
      asked.onerror = () => {
        opening = null;
        failed(asked.error);
      };
    });
    return opening;
  };
  const run = async (mode: IDBTransactionMode, what: (chats: IDBObjectStore) => void): Promise<void> => {
    const db = await opened();
    await new Promise<void>((done, failed) => {
      const work = db.transaction(CHATS, mode);
      work.oncomplete = () => done();
      work.onabort = () => failed(work.error);
      what(work.objectStore(CHATS));
      // At once, or it is lost when the window is being closed.
      if (mode === "readwrite") work.commit();
    });
  };
  return {
    all: async () => {
      let found: Kept[] = [];
      await run("readonly", (chats) => {
        const asked = chats.getAll() as IDBRequest<Kept[]>;
        asked.onsuccess = () => {
          found = asked.result;
        };
      });
      return found;
    },
    put: (chat) => run("readwrite", (chats) => void chats.put(chat)),
    remove: (ids) =>
      run("readwrite", (chats) => {
        for (const id of ids) chats.delete(id);
      }),
  };
}
