// A suggested change, marked where it stands in its note: what goes struck through, what comes underlined.
import { readProperties, splitNote, withoutLoading } from "@core/vault";
import type { DetailBlock, DetailSpec } from "@core/vault/view";
import { buttonClass, DetailPageRenderer, diff, hasUnseen, MarkedText, type PageMarks } from "@core/views";
import { cn } from "cn";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "./icon.tsx";
import type { Compared, LoadedNote, WaitingSuggestion } from "./store.ts";
import { Changed, day, titleOf, useDecision } from "./suggestions.tsx";
import { type Host, now, pageLook, timeZone } from "./ui.tsx";

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const fieldOf = (block: DetailBlock) => ("field" in block ? block.field : null);

/** Under this name too when its list could not be read as one, and is shown as words. */
const plainField = (field: string) => field.replace(/_text$/, "");

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A value with nothing in it that would be loaded from the web before the person approves it. */
function unloaded(before: string, from: unknown, to: unknown): unknown {
  if (typeof to === "string") return withoutLoading(before, to);
  if (Array.isArray(to)) return to.map((one) => unloaded(before, undefined, one));
  if (!isObject(to)) return to;
  const { src } = to;
  if (typeof src === "string" && /^\s*(?:https?:\/\/(?!localhost\/)|\/\/)/i.test(src))
    return isObject(from) && from.src === src ? to : from;
  return Object.fromEntries(Object.entries(to).map(([key, one]) => [key, unloaded(before, undefined, one)]));
}
const allUnloaded = <T,>(before: string, from: Record<string, unknown>, to: Record<string, T>) =>
  Object.fromEntries(
    Object.entries(to).map(([key, one]) => [key, unloaded(before, from[key], one)]),
  ) as Record<string, T>;

const EXTRA = /^data\.extra_\d+$/;

/**
 * The note as it was, with the sections that its type doesn't know under the names that they have in the note as it
 * would be. Both number them in order, so without this one that went would be taken for the one after it.
 */
function aligned(was: LoadedNote, is: LoadedNote): LoadedNote {
  const headingOf = (text = "") => /^##[ \t][^\n]*/.exec(text)?.[0].trim() ?? "";
  const extras = (note: LoadedNote) => Object.keys(note.source).filter((field) => EXTRA.test(field));
  const left = extras(is);
  const names = new Map<string, string>();
  const take = (field: string, at: number) => {
    if (at >= 0) names.set(field, left.splice(at, 1)[0] as string);
  };
  for (const field of extras(was))
    take(
      field,
      left.findIndex((other) => headingOf(is.source[other]) === headingOf(was.source[field])),
    );
  // As many others as there were: they have new headings.
  const others = extras(was).filter((field) => !names.has(field));
  const [old, other] = [
    others.filter((field) => headingOf(was.source[field]) !== ""),
    left.filter((field) => headingOf(is.source[field]) !== ""),
  ];
  for (const field of others)
    names.set(
      field,
      (old.length === other.length && other[old.indexOf(field)]) || field.replace("extra_", "extra_gone_"),
    );
  const named = (field: string) => names.get(field) ?? field;
  const key = (field: string) => named(`data.${field}`).slice("data.".length);
  const rename = (blocks: readonly DetailBlock[]) =>
    blocks.map((block) => ("field" in block ? { ...block, field: named(block.field) } : block));
  const { detail, record, source } = was;
  return {
    ...was,
    source: Object.fromEntries(Object.entries(source).map(([field, text]) => [named(field), text])),
    record: {
      ...record,
      data: Object.fromEntries(Object.entries(record.data).map(([field, value]) => [key(field), value])),
    },
    detail: {
      ...detail,
      main: rename(detail.main),
      ...(detail.sidebar ? { sidebar: rename(detail.sidebar) } : {}),
    },
  };
}

/** The page of both: that of the note as it would be, and in its place what would go. */
function pageOfBoth(was: DetailSpec, is: DetailSpec): DetailSpec {
  const merged = (from: readonly DetailBlock[] = [], to: readonly DetailBlock[] = []) => {
    const all = [...to];
    from.forEach((block, n) => {
      const field = fieldOf(block);
      // A list that is no list any more is there as words.
      if (field === null || all.some((b) => fieldOf(b) === field || fieldOf(b) === `${field}_text`)) return;
      const before = n === 0 ? null : fieldOf(from[n - 1] as DetailBlock);
      all.splice(before === null ? 0 : all.findIndex((b) => fieldOf(b) === before) + 1, 0, block);
    });
    return all;
  };
  return {
    ...is,
    main: merged(was.main, is.main),
    ...(is.sidebar || was.sidebar ? { sidebar: merged(was.sidebar, is.sidebar) } : {}),
  };
}

type Properties = Record<string, unknown>;

interface Marked {
  note: LoadedNote;
  marks: PageMarks;
  /** Each field that has to be seen for all of the change to be. */
  fields: string[];
  /** Something is different that no field of the page has, such as a comment or a property the type doesn't know. */
  more: boolean;
}

export function marksOf({ before, after }: Compared, from: LoadedNote, to: LoadedNote): Marked {
  const was = aligned(from, to);
  const is: LoadedNote = {
    ...to,
    source: allUnloaded(before, {}, to.source),
    record: { ...to.record, data: allUnloaded(before, was.record.data, to.record.data) },
  };
  const planned = to.record.data;
  const known = new Set(is.type.fields.map((f) => f.key));
  const values: Map<string, { was: string | string[] | null; isGone: boolean }> = new Map();
  const sections: Map<string, { before: string | null; after: string | null }> = new Map();
  const fields: string[] = [];

  for (const key of ["title", "archived", ...known]) {
    const [from, to] = [was.record.data[key], planned[key]];
    if (same(from, to)) continue;
    fields.push(`data.${key}`);
    // A picture is not words: what becomes of it is said above the page.
    if ([from, to].some((v) => typeof v === "object" && v !== null && !Array.isArray(v))) continue;
    const isNew = from === undefined || from === null;
    values.set(`data.${key}`, {
      was: isNew ? null : Array.isArray(from) ? from.map(String) : String(from),
      isGone: to === undefined || to === null,
    });
  }

  const sources = new Set([...Object.keys(was.source), ...Object.keys(is.source)]);
  const marked: string[] = [];
  for (const field of sources) {
    // Words that are a property were compared above, and a list that is no list any more is there twice.
    if (
      known.has(field.slice("data.".length)) ||
      (field !== plainField(field) && sources.has(plainField(field)))
    )
      continue;
    const [from = null, to = null] = [was.source[field], is.source[field]];
    if (from?.trimEnd() === to?.trimEnd()) continue;
    fields.push(field);
    marked.push(from ?? "", to ?? "");
    for (const name of [field, `${field}_text`]) sections.set(name, { before: from, after: to });
  }

  const [a, b] = [splitNote(before), splitNote(after)];
  const others = (yaml: string | null) => [
    Object.entries(readProperties(yaml) ?? {}).filter(([key]) => !known.has(key)),
    (yaml ?? "").split("\n").filter((line) => /(?:^|\s)#/.test(line)),
  ];
  const lines = new Set(marked.flatMap((text) => text.split(/\r?\n/)).map((line) => line.trimEnd()));
  const bodies = [a, b].map((n) => n.lines.slice(n.bodyStart).map((line) => line.trimEnd()));
  const [had, has] = [a, b].map(({ yaml }) => readProperties(yaml) ?? {}) as [Properties, Properties];
  const isNone = (v: unknown) => v === undefined || v === null || v === "";
  /** The page does not say all that the property does: it can't be read, or goes to an address. */
  const saysLess = (key: string) =>
    !same(had[key], has[key]) &&
    (same(was.record.data[key], planned[key]) ||
      (isNone(was.record.data[key]) && !isNone(had[key])) ||
      (isNone(planned[key]) && !isNone(has[key])) ||
      /\/\//.test(JSON.stringify([had[key], has[key]])));
  const more =
    hasUnseen(before, after) ||
    [...known].some(saysLess) ||
    !same(others(a.yaml), others(b.yaml)) ||
    diff(bodies[0] ?? [], bodies[1] ?? []).some(
      (run) => run.is !== "kept" && run.parts.some((line) => line !== "" && !lines.has(line)),
    );

  const data = { ...was.record.data, ...is.record.data };
  return {
    note: { ...is, detail: pageOfBoth(was.detail, is.detail), record: { ...is.record, data } },
    marks: { values, sections },
    fields,
    more,
  };
}

/** What is drawn of a mark, also of one without words. */
const drawn = (el: Element | null) =>
  el &&
  [el, ...el.querySelectorAll("[aria-label]")].map((e, n) => (n ? e.ariaLabel : e.textContent)).join("\n");
/** What goes and what comes look the same, such as two long addresses that are shown shortened. */
const isAlike = (mark: Element) => {
  const [del, ins] = [mark.querySelector(":scope > del"), mark.querySelector(":scope > ins")];
  return del !== null && ins !== null && drawn(del) === drawn(ins);
};

/** The properties of a note without a type that are different, as the note writes them. */
function PlainProperties({ before, after }: { before: string; after: string }) {
  const [a, b] = [before, after].map((text) => splitNote(text).yaml?.split("\n") ?? []);
  const runs = diff(a ?? [], b ?? []).filter((run) => run.is !== "kept");
  if (runs.length === 0) return null;
  return (
    <div data-change="properties" className="mt-4 space-y-1 text-sm">
      {runs.map(({ is, parts }) => {
        const Tag = is === "gone" ? "del" : "ins";
        return (
          <p key={`${is} ${parts.join("\n")}`} className="whitespace-pre-wrap break-words">
            <Tag>{parts.join("\n")}</Tag>
          </p>
        );
      })}
    </div>
  );
}

const bodyOf = (text: string) => {
  const { lines, bodyStart } = splitNote(text);
  return lines.slice(bodyStart).join("\n").trim();
};

/** Brings the first mark into view. Obsidian draws markdown a moment later than the page. */
function useFirstMark(page: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = page.current;
    const view = el?.ownerDocument.defaultView;
    if (!el || !view) return;
    let frame = 0;
    const look = (left: number) => {
      const mark = el.querySelector("[data-change] :is(del, ins)");
      if (mark) mark.scrollIntoView?.({ block: "center" });
      else if (left > 0) frame = view.requestAnimationFrame(() => look(left - 1));
    };
    frame = view.requestAnimationFrame(() => look(60));
    return () => view.cancelAnimationFrame(frame);
  }, [page]);
}

export function ChangeInNote({
  host,
  item,
  all,
  note: compared,
  show,
  onDecided,
}: {
  host: Host;
  item: WaitingSuggestion;
  /** Every change that waits for this note, this one too. */
  all: readonly WaitingSuggestion[];
  note: Compared;
  /** Another of them; null: the note as always. */
  show: (next: WaitingSuggestion | null) => void;
  onDecided: (approved: boolean) => void;
}) {
  const { before, after, was, is } = compared;
  const typed = was && is ? marksOf(compared, was, is) : null;
  const { busy, refused, decide } = useDecision(host, item, (_, approved) => onDecided(approved));
  const isOld = compared.refused !== null;
  const why = isOld
    ? "These lines have changed since this was suggested, so it no longer fits. Reject it, or close this and edit the note."
    : refused;
  const page = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLElement>(null);
  useFirstMark(page);
  useEffect(() => {
    // The button that brought the person here went with the page before.
    const doc = bar.current?.ownerDocument;
    if (doc && doc.activeElement === doc.body) bar.current?.focus({ preventScroll: true });
  }, []);
  // What the page has no place for is said above it: nothing is approved that was not seen.
  const [isHidden, setHidden] = useState(false);
  const wanted = typed?.fields.join(" ") ?? "";
  const more = typed ? typed.more : hasUnseen(before, after);
  useLayoutEffect(() => {
    const all = [...(page.current?.querySelectorAll<HTMLElement>("[data-change]") ?? [])];
    const seen = new Set(all.map((el) => plainField(el.dataset.change ?? "")));
    setHidden(
      more ||
        all.some(isAlike) ||
        wanted.split(" ").some((field) => field !== "" && !seen.has(plainField(field))),
    );
  }, [wanted, more]);
  const at = all.indexOf(item);
  const look = typed && pageLook(typed.note);
  return (
    <>
      <section
        ref={bar}
        tabIndex={-1}
        aria-label="Suggested change"
        className="sticky top-0 z-20 border-pending/35 border-b bg-pending-surface text-pending-foreground outline-none"
      >
        <div className="mx-auto flex max-w-[70rem] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 min-[26rem]:px-6 sm:px-8">
          <div className="min-w-0 flex-[1_1_14rem]">
            <p>
              <span className="font-semibold">{item.from}</span> suggests a change{" "}
              <span className="whitespace-nowrap text-sm">· {day(item.made)}</span>
            </p>
            {item.why ? <p className="text-sm">{item.why}</p> : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {all.length > 1 ? (
              <span className="-ml-2 flex items-center text-sm">
                <button
                  type="button"
                  aria-label="Previous change"
                  disabled={busy || at <= 0}
                  onClick={() => show(all[at - 1] ?? null)}
                  className={cn(buttonClass.quiet, "px-2 text-pending-foreground")}
                >
                  <Icon name="chevron-left" />
                </button>
                <span className="tabular whitespace-nowrap">
                  {at + 1} of {all.length}
                </span>
                <button
                  type="button"
                  aria-label="Next change"
                  disabled={busy || at === all.length - 1}
                  onClick={() => show(all[at + 1] ?? null)}
                  className={cn(buttonClass.quiet, "px-2 text-pending-foreground")}
                >
                  <Icon name="chevron-right" />
                </button>
              </span>
            ) : null}
            <button
              type="button"
              disabled={busy || isOld}
              onClick={() => void decide(true)}
              className={buttonClass.primary}
            >
              Approve
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void decide(false)}
              className={buttonClass.outline}
            >
              Reject
            </button>
            <button
              type="button"
              aria-label="Close, and decide later"
              disabled={busy}
              onClick={() => show(null)}
              className={cn(buttonClass.quiet, "px-2 text-pending-foreground")}
            >
              <Icon name="x" />
            </button>
          </div>
          {why ? (
            <p role="alert" className="w-full text-sm">
              {why}
            </p>
          ) : null}
          {isHidden || isOld ? (
            // It stays in view, so a long one may not take all of a small pane.
            <div className="max-h-[min(40vh,20rem)] w-full overflow-y-auto text-sm">
              <Changed item={item} fields={is?.type.fields} was={isOld ? "When suggested" : "Now"} />
            </div>
          ) : null}
        </div>
      </section>
      <div ref={page}>
        {typed && look ? (
          <div className={look.className}>
            <DetailPageRenderer
              data={typed.note.record}
              config={typed.note.detail}
              marks={typed.marks}
              cover={look.cover}
              leading={look.leading}
              now={now()}
              timeZone={timeZone()}
            />
          </div>
        ) : (
          <article className="mx-auto max-w-[48rem] px-4 py-6 [--measure:none] min-[26rem]:px-6 sm:px-8 sm:py-8">
            <h1 className="t-page break-words">{titleOf(item.note)}</h1>
            <PlainProperties before={before} after={after} />
            <div data-change="words" className="mt-6">
              <MarkedText before={bodyOf(before)} after={withoutLoading(before, bodyOf(after))} />
            </div>
          </article>
        )}
      </div>
    </>
  );
}
