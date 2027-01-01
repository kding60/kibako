// The chats that were had, so that one can be read again and gone on with. Kept in this app on this computer
// (IndexedDB) and not in the vault, which may be synced or backed up to somewhere else.
import { type Turn, turnIsOver } from "./chat.ts";
import type { Powers } from "./claude.ts";
import { commandIn } from "./commands.ts";
import { type Attached, namesOf } from "./files.ts";
import type { Place } from "./places.ts";

export interface Kept {
  id: string;
  /** The path of the note or collection that it is about; null for none. Not in one from before there was any. */
  page?: string | null;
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
  queue: readonly { asked: string; about: About; files?: readonly Attached[] }[];
  /** What the person turned on or off in it, other than the settings say. */
  chosen?: Partial<Powers>;
  /** The pages that may be opened in it. */
  addresses?: readonly string[];
}

/** What went along with a question: the path of what was open, and what was added. */
export interface About {
  open: string | null;
  places: readonly Place[];
}

/** One from before chats had a page belongs to what its last question was about. */
export const pageOf = ({ page, about }: Pick<Kept, "page" | "about">): string | null =>
  page === undefined ? (about?.open ?? null) : page;

export const placesMoved = (places: readonly Place[], from: string, to: string): readonly Place[] =>
  places.some(({ path }) => path === from)
    ? places.map((place) => (place.path === from ? { ...place, path: to } : place))
    : places;
/** The same when it has nothing to do with it. */
export function aboutMoved(about: About, from: string, to: string): About {
  const places = placesMoved(about.places, from, to);
  if (about.open !== from && places === about.places) return about;
  return { open: about.open === from ? to : about.open, places };
}
/** A note, a folder or a collection is somewhere else now. The same chat when it has nothing to do with it. */
export function chatMoved(chat: Kept, from: string, to: string): Kept {
  const page = pageOf(chat);
  const about = chat.about && aboutMoved(chat.about, from, to);
  const queue = chat.queue.map((one) => {
    const moved = aboutMoved(one.about, from, to);
    return moved === one.about ? one : { ...one, about: moved };
  });
  return page !== from && about === chat.about && queue.every((one, at) => one === chat.queue[at])
    ? chat
    : { ...chat, page: page === from ? to : page, about, queue };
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
  const first = firstOf(chat);
  // A picture can be sent without a word.
  const title = first?.asked.replace(/\s+/g, " ").trim() || namesOf(first?.files);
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

/** What was attached to a question of it, each once. */
const filesOf = ({ turns, queue }: Kept): Attached[] => [
  ...new Map([...turns, ...queue].flatMap(({ files = [] }) => files).map((file) => [file.id, file])).values(),
];
const withFiles = (chat: Kept, change: (file: Attached) => Attached): Kept => {
  const changed = <Of extends { files?: readonly Attached[] }>(one: Of): Of =>
    one.files ? { ...one, files: one.files.map(change) } : one;
  return { ...chat, turns: chat.turns.map(changed), queue: chat.queue.map(changed) };
};

/** One list of things in the database of that name. */
function storeIn(database: string, list: string, options?: IDBObjectStoreParameters) {
  let opening: Promise<IDBDatabase> | null = null;
  const opened = () => {
    opening ??= new Promise<IDBDatabase>((done, failed) => {
      const asked = indexedDB.open(database, 1);
      asked.onupgradeneeded = () => asked.result.createObjectStore(list, options);
      asked.onsuccess = () => done(asked.result);
      asked.onerror = () => {
        opening = null;
        failed(asked.error);
      };
    });
    return opening;
  };
  return async (mode: IDBTransactionMode, what: (all: IDBObjectStore) => void): Promise<void> => {
    const db = await opened();
    await new Promise<void>((done, failed) => {
      const work = db.transaction(list, mode);
      work.oncomplete = () => done();
      work.onabort = () => failed(work.error);
      what(work.objectStore(list));
      // At once, or it is lost when the window is being closed.
      if (mode === "readwrite") work.commit();
    });
  };
}

/**
 * A chat is written again every few seconds while there is an answer. Its files are kept apart, so that they are
 * written once: in a database of their own, because an earlier Kibako can't open one that has got a new list.
 */
export function historyIn(name: string): History {
  const chats = storeIn(name, "chats", { keyPath: "id" });
  const files = storeIn(`${name}-files`, "files");
  const keyOf = (chat: string, file: string) => `${chat} ${file}`;
  const written = new Set<string>();
  const removeFiles = async (keys: readonly string[]) => {
    if (keys.length === 0) return;
    for (const key of keys) written.delete(key);
    await files("readwrite", (all) => {
      for (const key of keys) all.delete(key);
    });
  };
  return {
    all: async () => {
      let found: Kept[] = [];
      await chats("readonly", (all) => {
        const asked = all.getAll() as IDBRequest<Kept[]>;
        asked.onsuccess = () => {
          found = asked.result;
        };
      });
      const blobs = new Map<string, Blob>();
      await files("readonly", (all) => {
        const asked = all.openCursor();
        asked.onsuccess = () => {
          const at = asked.result;
          if (!at) return;
          // Only a handle: what is in it is read when it is needed.
          blobs.set(String(at.key), at.value as Blob);
          at.continue();
        };
      });
      const wanted = new Set(found.flatMap((chat) => filesOf(chat).map(({ id }) => keyOf(chat.id, id))));
      for (const key of blobs.keys()) if (wanted.has(key)) written.add(key);
      // Of chats that were deleted by a Kibako that knew nothing of files.
      await removeFiles([...blobs.keys()].filter((key) => !wanted.has(key) && !written.has(key)));
      return found.map((chat) =>
        withFiles(chat, (file) => ({ ...file, file: blobs.get(keyOf(chat.id, file.id)) ?? null })),
      );
    },
    put: async (chat) => {
      const fresh = filesOf(chat).flatMap(({ id, file }) => {
        const key = keyOf(chat.id, id);
        return file && !written.has(key) ? [{ key, file }] : [];
      });
      for (const { key } of fresh) written.add(key);
      const kept =
        fresh.length > 0 &&
        files("readwrite", (all) => {
          for (const { key, file } of fresh) all.put(file, key);
        }).catch((error) => {
          // Tried again with the next change.
          for (const { key } of fresh) written.delete(key);
          throw error;
        });
      await Promise.all([
        kept,
        chats("readwrite", (all) => void all.put(withFiles(chat, (file) => ({ ...file, file: null })))),
      ]);
    },
    remove: async (ids) => {
      const gone = [...written].filter((key) => ids.some((id) => key.startsWith(`${id} `)));
      // Both begun at once: what is put back meanwhile is written after them, with its files.
      await Promise.all([
        chats("readwrite", (all) => {
          for (const id of ids) all.delete(id);
        }),
        removeFiles(gone),
      ]);
    },
  };
}
