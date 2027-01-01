// Which pages on the web the assistant may open: only those at an address that it was given, by the person or by a
// search. One that it writes itself could have something from a note in it, and whoever has that page would read it.
import type { Line } from "./claude.ts";

/** The same page, however it is written. Null for what is no address of a page. */
function pageAt(address: string): string | null {
  try {
    const { protocol, host, pathname, search, username, password } = new URL(address);
    if (!/^https?:$/.test(protocol) || username !== "" || password !== "") return null;
    return `${host}${pathname.replace(/\/+$/, "")}${search}`;
  } catch {
    return null;
  }
}

interface Use {
  type?: string;
  id?: string;
  name?: string;
  input?: { query?: unknown };
  tool_use_id?: string;
  content?: unknown;
}

/** The pages that a search found. */
function foundIn(result: unknown, text: unknown, query: string): unknown[] {
  const { results } = (result ?? {}) as { results?: unknown };
  if (Array.isArray(results))
    return (results as ({ content?: unknown } | string | null)[]).flatMap((one) =>
      typeof one === "object" && Array.isArray(one?.content) ? (one.content as unknown[]) : [],
    );
  // Of a subagent's there is only the text. The words that were searched for stand in it as they are, and can look
  // like a list of pages themselves: only the list right after them counts.
  const before = `Web search results for query: "${query}"\n\nLinks: `;
  if (typeof text !== "string" || !text.startsWith(before)) return [];
  try {
    const pages: unknown = JSON.parse(text.slice(before.length).split("\n", 1)[0] ?? "");
    return Array.isArray(pages) ? pages : [];
  } catch {
    return [];
  }
}

/** What can come after an address without a space: the next cell of a table, or the end of a sentence. */
const AFTER = /[,;)\]}']/g;
/** As people write them too, such as example.com/jobs. No longer than an address is, whatever a file has in it. */
const ADDRESS = /(?:https?:\/\/|\b(?:[\p{L}\p{N}-]{1,63}\.){1,8}\p{L}{2,24}\b)[^\s<>"`|]{0,2001}/giu;
const LONGEST = 2000;
const REST = /[^\s<>"`|]*/y;
const MOST_KEPT = 2000;
/** Of one address: a line can be a long list of them without a space. */
const MOST_CUTS = 20;

/** Of one chat: they stay known when the program that answers is started again. */
export class Addresses {
  /** As it was given, by the page. */
  private known = new Map<string, string>();
  /** Of the tools that find addresses, by the call: which it is, and what was searched for. */
  private calls = new Map<string, { name: string; query: string }>();

  private add(address: unknown): void {
    const page = typeof address === "string" ? pageAt(address) : null;
    if (page !== null && !this.known.has(page)) this.known.set(page, String(address));
  }

  static from(kept: readonly string[]): Addresses {
    const addresses = new Addresses();
    for (const address of kept) addresses.add(address);
    return addresses;
  }
  /** To keep them with the chat: the newest when there are very many. */
  all(): string[] {
    return [...this.known.values()].slice(-MOST_KEPT);
  }

  /** All that stand in the words of the person, or of a file they attached. Not in those of the assistant. */
  addFrom(words: string): void {
    ADDRESS.lastIndex = 0;
    for (let match = ADDRESS.exec(words); match; match = ADDRESS.exec(words)) {
      const [found] = match;
      const ends = [...found.matchAll(AFTER)].map(({ index }) => index).slice(0, MOST_CUTS);
      const scheme = /^https?:/i.test(found) ? "" : "https://";
      let shorter = 0;
      // Half of one that is longer was given by nobody.
      const isHalf = found.length > LONGEST;
      for (const end of [...ends, ...(isHalf ? [] : [found.length])]) {
        for (let to = end; to > shorter; to--) {
          this.add(scheme + found.slice(0, to));
          if (!/[.,;:!?)\]}*_”’']/u.test(found[to - 1] ?? "")) break;
        }
        shorter = end;
      }
      // Another can begin right after it.
      if (ends[0] !== undefined) ADDRESS.lastIndex = match.index + ends[0];
      else if (isHalf) {
        REST.lastIndex = ADDRESS.lastIndex;
        REST.exec(words);
        ADDRESS.lastIndex = REST.lastIndex;
      }
    }
  }

  /** What a search found, by a subagent too, and where a page has moved to. */
  read(line: Line): void {
    const { content } = (line.message ?? {}) as { content?: unknown };
    if (!Array.isArray(content)) return;
    for (const { type, id, name, input, tool_use_id, content: text } of content as Use[]) {
      if (
        line.type === "assistant" &&
        type === "tool_use" &&
        id &&
        name &&
        /^Web(?:Search|Fetch)$/.test(name)
      )
        this.calls.set(id, { name, query: String(input?.query ?? "") });
      if (line.type !== "user" || type !== "tool_result" || !tool_use_id) continue;
      const call = this.calls.get(tool_use_id);
      if (call?.name === "WebSearch")
        for (const page of foundIn(line.tool_use_result, text, call.query) as ({ url?: unknown } | null)[])
          this.add(page?.url);
      // Not from the text alone, which a page can have a say in: a subagent can't follow one that has moved.
      const { code, result } = (line.tool_use_result ?? {}) as { code?: unknown; result?: unknown };
      if (call?.name === "WebFetch" && Number(code) >= 300 && Number(code) < 400)
        this.add(/^\s*Redirect URL[^:\n]*: (\S+)$/m.exec(String(result))?.[1]);
    }
  }

  /** As it was given, and not as the assistant writes it: what it may change, it could say something with. */
  given(address: unknown): string | null {
    const page = typeof address === "string" ? pageAt(address) : null;
    return (page !== null && this.known.get(page)) || null;
  }
}
