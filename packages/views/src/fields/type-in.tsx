// Typing a value where it stands on a page: words, a number, an address, the names of a list.
import type { FieldEdit } from "@core/vault/view";
import { getField } from "@core/vault/view";
import { cn } from "cn";
import { PencilIcon, XIcon } from "lucide-react";
import {
  type KeyboardEvent,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { PatchResult } from "../types.ts";
import { usePress } from "../use-press.ts";
import { formatDuration, toFiniteNumber, toStringList } from "../utils/format.ts";
import { WritingContext } from "../write.tsx";
import { ROOM, SPOT } from "./spot.ts";

export type Typed = "text" | "link" | "number" | "minutes";
export type Shown = (now?: string | string[]) => ReactNode;

/** What shows how to write it, where there is nothing yet. */
export const HINTS: Record<Typed | "list", string> = {
  text: "",
  link: "https://",
  number: "",
  minutes: "25 min",
  list: "One, two",
};

const plainly = (words: string) => words.replace(/\s+/g, " ").trim();

/** The value as it is typed: with the markup the note has, minutes in words. */
function wordsOf(kind: Typed, value: unknown, source: string | undefined): string {
  const n = kind === "minutes" ? toFiniteNumber(value) : undefined;
  if (n !== undefined) return formatDuration(n);
  return source ?? (value === undefined || value === null ? "" : String(value));
}

/**
 * A line that is as wide and as tall as its words, in the type of what is around it. Enter, Escape and leaving
 * it are the same, as they are where a section is written.
 */
export function Line({
  value,
  label,
  hint,
  onDone,
  className,
}: {
  value: string;
  label: string;
  hint?: string;
  /** `null`: nothing changed. `key`: it was done from the keyboard, so the focus has to go somewhere. */
  onDone: (words: string | null, key: boolean) => void;
  className?: string;
}) {
  const [words, setWords] = useState(value);
  // The note may say something else by the time the person is done; that is no change of theirs.
  const [first] = useState(value);
  const input = useRef<HTMLTextAreaElement>(null);
  const over = useRef(false);
  useLayoutEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  const done = (key: boolean) => {
    if (over.current) return;
    over.current = true;
    const next = plainly(words);
    onDone(next === plainly(first) ? null : next, key);
  };
  return (
    <span className={cn("inline-grid min-w-[3ch] max-w-full align-top", className)}>
      <span aria-hidden className="invisible whitespace-pre-wrap break-words [grid-area:1/1]">
        {words || hint}{" "}
      </span>
      <textarea
        ref={input}
        rows={1}
        cols={1}
        aria-label={label}
        placeholder={hint}
        value={words}
        onChange={(event) => setWords(event.target.value)}
        onBlur={() => done(false)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key !== "Enter" && event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          done(true);
        }}
        className="kibako-line [grid-area:1/1]"
      />
    </span>
  );
}

/** Opens in place, and gives the focus back to what opened it when that was the keyboard. */
function useInPlace() {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const back = useRef(false);
  useEffect(() => {
    if (!open && back.current) opener.current?.focus();
    back.current = false;
  }, [open]);
  return {
    open,
    opener,
    start: () => setOpen(true),
    close: (key: boolean) => {
      back.current = key;
      setOpen(false);
    },
  };
}

interface TypeInProps {
  edit: FieldEdit;
  data: Record<string, unknown>;
  save: (value: string | string[] | null) => Promise<PatchResult>;
  children: Shown;
}

export function TypeIn({ edit, kind, data, save, children }: TypeInProps & { kind: Typed }) {
  const source = useContext(WritingContext)?.source[edit.field];
  const value = getField(data, edit.field);
  const [typed, press] = usePress<string | null>(data, null, (to) => save(to || null));
  const { open, opener, start, close } = useInPlace();
  const change = `Change ${edit.label.toLowerCase()}`;
  if (open)
    return (
      <span data-edits={edit.field}>
        <Line
          value={wordsOf(kind, value, source)}
          label={edit.label}
          hint={HINTS[kind] || edit.label}
          onDone={(words, key) => {
            close(key);
            if (words !== null) press(words);
          }}
        />
      </span>
    );
  const shown = typed === null ? children() : <span>{typed || "None"}</span>;
  // An address is there to be followed: beside it is what changes it.
  if (kind === "link")
    return (
      <span data-edits={edit.field} className="group/link inline-flex max-w-full items-center gap-1">
        {shown}
        <button
          ref={opener}
          type="button"
          aria-label={change}
          title={change}
          onClick={start}
          className="shrink-0 cursor-pointer rounded-sm p-1 pointer-coarse:p-2.5 text-muted-foreground opacity-0 hover:bg-foreground/7 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring group-hover/link:opacity-100 pointer-coarse:opacity-100"
        >
          <PencilIcon aria-hidden className="size-3.5" />
        </button>
      </span>
    );
  return (
    <span data-edits={edit.field}>
      <button
        ref={opener}
        type="button"
        title={change}
        onClick={start}
        className={cn(SPOT, ROOM, "cursor-text text-left focus-visible:outline-2 focus-visible:outline-ring")}
      >
        <span className="sr-only">{change}: </span>
        {shown}
      </button>
    </span>
  );
}

/** The names of a list: each can be taken out, and one more typed. Saved once, when the person is done. */
export function Names({ edit, data, save, children }: TypeInProps) {
  const saved = toStringList(getField(data, edit.field));
  const [value, press] = usePress<string[]>(data, saved, (to) => save(to.length > 0 ? to : null));
  const { open, opener, start, close } = useInPlace();
  const began = useRef<string[]>([]);
  const change = `Change ${edit.label.toLowerCase()}`;
  if (open)
    return (
      <span data-edits={edit.field} className="block">
        <NamesForm
          label={edit.label}
          names={value}
          onDone={(names, key) => {
            close(key);
            // Only what was put in and taken out: the list may have changed elsewhere meanwhile.
            const added = names.filter((name) => !began.current.includes(name) && !value.includes(name));
            const gone = began.current.filter((name) => !names.includes(name));
            const next = [...value.filter((name) => !gone.includes(name)), ...added];
            if (next.join("\n") !== value.join("\n")) press(next);
          }}
        />
      </span>
    );
  return (
    <span data-edits={edit.field} className="inline-flex min-w-0 max-w-full">
      <button
        ref={opener}
        type="button"
        title={change}
        onClick={() => {
          began.current = value;
          start();
        }}
        className="group/names min-w-0 max-w-full cursor-pointer rounded-sm text-left focus-visible:outline-2 focus-visible:outline-ring"
      >
        <span className="sr-only">{change}: </span>
        {value.length > 0 ? children(value) : "None"}
      </button>
    </span>
  );
}

export function NamesForm({
  label,
  names: first,
  onDone,
}: {
  label: string;
  names: string[];
  onDone: (names: string[], key: boolean) => void;
}) {
  const [names, setNames] = useState(first);
  const [word, setWord] = useState("");
  const box = useRef<HTMLSpanElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const over = useRef(false);
  useLayoutEffect(() => input.current?.focus(), []);
  /** With what is typed but not yet put in. */
  const all = (more = word) => {
    const added = more
      .split(",")
      .map(plainly)
      .filter((w) => w !== "" && !names.includes(w));
    return [...names, ...new Set(added)];
  };
  const done = (list: string[], key: boolean) => {
    if (over.current) return;
    over.current = true;
    onDone(list, key);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.stopPropagation();
      done(all(), true);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (word.trim() === "") return done(names, true);
      setNames(all());
      setWord("");
    } else if (event.key === "Backspace" && word === "" && event.target === input.current) {
      setNames(names.slice(0, -1));
    }
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: keys of the controls inside
    <span
      ref={box}
      onKeyDown={onKeyDown}
      onBlur={(event) => {
        if (!box.current?.contains(event.relatedTarget)) done(all(), false);
      }}
      className="flex min-w-0 flex-wrap items-center gap-1.5"
    >
      {names.map((name) => (
        <span
          key={name}
          className="inline-flex h-7 min-w-0 max-w-full items-center rounded-sm pointer-coarse:h-9 bg-foreground/7 pl-2 text-secondary-foreground text-xs"
        >
          <span className="truncate first-letter:uppercase">{name}</span>
          <button
            type="button"
            aria-label={`Take out ${name}`}
            // Safari gives a pressed button no focus, which would look like leaving.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              setNames(names.filter((n) => n !== name));
              input.current?.focus();
            }}
            className="flex size-7 pointer-coarse:size-9 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            <XIcon aria-hidden className="size-3" />
          </button>
        </span>
      ))}
      <input
        ref={input}
        aria-label={`Add to ${label.toLowerCase()}`}
        placeholder="Add…"
        value={word}
        onChange={({ target: { value } }) => {
          if (!value.includes(",")) return setWord(value);
          setNames(all(value));
          setWord("");
        }}
        className="kibako-line w-24 min-w-0 flex-1 text-sm"
      />
    </span>
  );
}
