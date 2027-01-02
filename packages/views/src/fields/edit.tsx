// Setting a field where it stands on a page. It looks like the page until the person points at it.
import type { FieldEdit } from "@core/vault/view";
import { getField, NEW_PLACE, parseDay } from "@core/vault/view";
import { cn } from "cn";
import { ChevronDownIcon, PlusIcon } from "lucide-react";
import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { buttonClass } from "../chrome/button.ts";
import { ViewHostContext } from "../host.ts";
import { MarkedValue, MarksContext } from "../marked.tsx";
import type { PatchFieldFn, PatchResult } from "../types.ts";
import { usePress } from "../use-press.ts";
import { humanize, isPresent } from "../utils/format.ts";
import { WritingContext } from "../write.tsx";
import { PictureButton } from "./picture.tsx";
import { PracticeStars } from "./practice.tsx";
import { ROOM, SPOT } from "./spot.ts";
import { HINTS, Names, type Shown, TypeIn } from "./type-in.tsx";

type Value = string | string[] | number | null;

interface Edits {
  of: ReadonlyMap<string, FieldEdit>;
  /** Those the note has nothing for yet. */
  missing: readonly FieldEdit[];
  data: Record<string, unknown>;
  save: (field: string, value: Value) => Promise<PatchResult>;
}

/** What can be set on this page; null where nothing can. */
export const EditsContext = createContext<Edits | null>(null);

const ADD = "add";
const CONTROLS = "select, button, input, textarea, [role=slider]";

/** The edits of a page. A field that comes or goes takes its control with it: `page` finds the focus another. */
export function useEdits(
  list: readonly FieldEdit[] | undefined,
  data: Record<string, unknown>,
  patchField: PatchFieldFn | undefined,
) {
  const page = useRef<HTMLElement>(null);
  const changed = useRef<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once for each reading of the note
  useLayoutEffect(() => {
    const field = changed.current;
    changed.current = null;
    const doc = page.current?.ownerDocument;
    if (field === null || !page.current || !doc || doc.activeElement !== doc.body) return;
    const places = [...page.current.querySelectorAll<HTMLElement>("[data-edits]")];
    const place =
      places.find((el) => el.dataset.edits === field) ?? places.find((el) => el.dataset.edits === ADD);
    const next = place?.querySelector<HTMLElement>(CONTROLS) ?? page.current.querySelector<HTMLElement>("h1");
    if (next?.tagName === "H1") next.tabIndex = -1;
    next?.focus();
  }, [data]);
  const edits: Edits | null =
    list && patchField
      ? {
          of: new Map(list.map((edit) => [edit.field, edit])),
          missing: list.filter(({ field }) => !isPresent(getField(data, field))),
          data,
          save: async (field, value) => {
            changed.current = field;
            const result = await patchField(field, value);
            if (!result.ok) changed.current = null;
            return result;
          },
        }
      : null;
  return { edits, page };
}

/** The system's own menu lies over what it changes: right on a phone too. */
const OVER = "absolute inset-0 size-full cursor-pointer appearance-none opacity-0";

/** A field's value, which the person can set there when its type lets them. `now`: what they just chose. */
export function Editable({
  field,
  chip = false,
  children,
}: {
  field: string;
  /** It has a shape of its own. */
  chip?: boolean;
  children: Shown;
}) {
  const edits = useContext(EditsContext);
  const mark = useContext(MarksContext)?.values.get(field);
  if (mark)
    return (
      <MarkedValue field={field} {...mark}>
        {children}
      </MarkedValue>
    );
  const edit = edits?.of.get(field);
  if (!edits || !edit) return children();
  const save = (value: Value) => edits.save(field, value);
  switch (edit.kind) {
    case "rating":
      return (
        <span data-edits={field}>
          <PracticeStars
            spec={edit}
            data={edits.data}
            save={save}
            required={edit.required}
            size="strip"
            className="align-[-0.25em]"
          />
        </span>
      );
    case "choice":
      return (
        <Choice edit={edit} data={edits.data} save={save} chip={chip}>
          {children}
        </Choice>
      );
    case "date":
      return (
        <Day edit={edit} data={edits.data} save={save}>
          {children}
        </Day>
      );
    case "list":
      return (
        <Names edit={edit} data={edits.data} save={save}>
          {children}
        </Names>
      );
    case "image":
      return children();
    default:
      return (
        <TypeIn edit={edit} kind={edit.kind} data={edits.data} save={save}>
          {children}
        </TypeIn>
      );
  }
}

interface EditProps<K extends FieldEdit["kind"]> {
  edit: Extract<FieldEdit, { kind: K }>;
  data: Record<string, unknown>;
  save: (value: Value) => Promise<PatchResult>;
  children: Shown;
}

const textOf = (data: Record<string, unknown>, field: string): string => String(getField(data, field) ?? "");
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function Choice({ edit, data, save, chip, children }: EditProps<"choice"> & { chip: boolean }) {
  const [value, press] = usePress(data, textOf(data, edit.field), (to: string) => save(to || null));
  return (
    <span
      data-edits={edit.field}
      className={cn(SPOT, chip ? "inline-flex" : ROOM)}
      title={`Change ${edit.label.toLowerCase()}`}
    >
      {children(value || "None")}
      <select
        aria-label={edit.label}
        value={value}
        onChange={(event) => press(event.target.value)}
        className={OVER}
      >
        {edit.options.map((option) => (
          <option key={option} value={option}>
            {capital(humanize(option))}
          </option>
        ))}
        {edit.required ? null : <option value="">None</option>}
      </select>
    </span>
  );
}

/** What was opened closes again: the focus goes back to what opened it. */
function useOpen<T, E extends HTMLElement>() {
  const [open, setOpen] = useState<T | null>(null);
  const opener = useRef<E>(null);
  const was = useRef(false);
  useEffect(() => {
    if (open === null && was.current) opener.current?.focus();
    was.current = open !== null;
  }, [open]);
  return { open, setOpen, opener };
}

function Day({ edit, data, save, children }: EditProps<"date">) {
  const [value, press] = usePress(data, textOf(data, edit.field), (to: string) => save(to || null));
  const { open, setOpen, opener } = useOpen<true, HTMLButtonElement>();
  return (
    <span data-edits={edit.field}>
      {open ? (
        <DayForm
          // The note changed meanwhile: what is asked is about the new date.
          key={value}
          edit={edit}
          value={value}
          onSet={(to) => {
            setOpen(null);
            if (to !== value) press(to);
          }}
          onCancel={() => setOpen(null)}
        />
      ) : (
        <button
          ref={opener}
          type="button"
          title={`Change ${edit.label.toLowerCase()}`}
          onClick={() => setOpen(true)}
          className={cn(SPOT, ROOM, "text-left focus-visible:outline-2 focus-visible:outline-ring")}
        >
          <span className="sr-only">Change {edit.label.toLowerCase()}: </span>
          {children(value || "None")}
        </button>
      )}
    </span>
  );
}

const INPUT =
  "h-10 rounded-md border border-input bg-card px-2 text-base text-foreground outline-none placeholder:text-muted-foreground placeholder:opacity-100 hover:bg-card focus-visible:ring-2 focus-visible:ring-ring sm:h-8 sm:text-sm";
const MONTHS = Array.from({ length: 12 }, (_, i) =>
  new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2000, i, 1))),
);

/** The date a form says: with a year, or "--MM-DD" without one; "" when there is no such day. */
export function dayOf(form: FormData): string {
  const get = (name: string) => String(form.get(name) ?? "").trim();
  const text =
    form.get("month") === null
      ? get("date")
      : `${get("year")
          .padStart(4, "0")
          .replace(/^0000$/, "-")}-${get("month")}-${get("day").padStart(2, "0")}`;
  return parseDay(text) ? text : "";
}

/** A date to choose. One that comes round every year can be without its year. */
function DayForm({
  edit,
  value,
  named = false,
  onSet,
  onCancel,
}: {
  edit: EditProps<"date">["edit"];
  value: string;
  /** Says which date it is, where nothing beside it does. */
  named?: boolean;
  /** "": no date. */
  onSet: (value: string) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const first = useRef<HTMLInputElement & HTMLSelectElement>(null);
  const day = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);
  const [, year = "", month = "", date = ""] = /^(\d{4}|-)-(\d\d)-(\d\d)$/.exec(value) ?? [];
  const parts = edit.yearly || year === "-";
  return (
    <form
      className="flex flex-wrap items-center gap-x-4 gap-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        const to = dayOf(new FormData(event.currentTarget));
        if (to !== "") return onSet(to);
        day.current?.setCustomValidity("There is no such day.");
        day.current?.reportValidity();
      }}
      onChange={() => day.current?.setCustomValidity("")}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onCancel();
      }}
    >
      <label htmlFor={id} className={named ? "text-muted-foreground text-sm" : "sr-only"}>
        {edit.label}
      </label>
      <span className="flex flex-wrap items-center gap-2">
        {parts ? (
          <>
            <span className="relative inline-flex items-center">
              <select
                ref={first}
                id={id}
                name="month"
                required
                defaultValue={month}
                className={cn(INPUT, "appearance-none bg-none pr-7 invalid:text-muted-foreground")}
              >
                <option value="" hidden>
                  Month
                </option>
                {MONTHS.map((name, i) => (
                  <option key={name} value={String(i + 1).padStart(2, "0")}>
                    {name}
                  </option>
                ))}
              </select>
              <ChevronDownIcon
                aria-hidden
                className="pointer-events-none absolute right-2 size-3.5 opacity-70"
              />
            </span>
            <input
              ref={day}
              name="day"
              type="number"
              aria-label="Day"
              placeholder="Day"
              required
              min={1}
              max={31}
              defaultValue={date && Number(date)}
              className={cn(INPUT, "w-16")}
            />
            <input
              name="year"
              type="number"
              aria-label="Year, if you know it"
              placeholder="Year?"
              min={1000}
              max={9999}
              defaultValue={year === "-" ? "" : year}
              className={cn(INPUT, "w-20")}
            />
          </>
        ) : (
          <input
            ref={(el) => {
              first.current = el as typeof first.current;
              day.current = el;
            }}
            id={id}
            name="date"
            type="date"
            required
            defaultValue={value}
            className={INPUT}
          />
        )}
      </span>
      <span className="flex items-center gap-2.5">
        <button type="submit" className={buttonClass.outline}>
          Set
        </button>
        <button type="button" className="link text-sm" onClick={onCancel}>
          Cancel
        </button>
        {value && !edit.required ? (
          <button type="button" className="link text-sm" onClick={() => onSet("")}>
            Clear
          </button>
        ) : null}
      </span>
    </form>
  );
}

/** What the page has nothing for yet: a field, or a section by its block. */
export interface MissingSection {
  field: string;
  label: string;
}

const HEADING = "A heading of my own";

/** Sets a field the note has nothing for, or starts a section, which its page therefore doesn't show. */
export function AddDetail({ sections }: { sections: readonly MissingSection[] }) {
  const edits = useContext(EditsContext);
  const writing = useContext(WritingContext);
  const { open, setOpen, opener } = useOpen<FieldEdit, HTMLSelectElement>();
  const { notify } = useContext(ViewHostContext);
  // A picture needs somewhere to be put.
  const missing = (edits?.missing ?? []).filter((e) => e.kind !== "image" || writing);
  // It was written elsewhere while the form was open.
  if (open && !missing.some(({ field }) => field === open.field)) setOpen(null);
  if (!edits || (missing.length === 0 && !writing)) return null;
  if (open)
    return (
      <span data-edits={ADD} className="mt-1.5 w-full">
        <AddForm
          edit={open}
          data={edits.data}
          onSet={async (value) => {
            const { field } = open;
            setOpen(null);
            const result = await edits.save(field, value);
            if (!result.ok) notify(result.message);
          }}
          onCancel={() => setOpen(null)}
        />
      </span>
    );
  const [only] = missing;
  const words = !writing && missing.length === 1 && only ? `Add ${only.label.toLowerCase()}` : "Add detail";
  const fields = missing.map((edit) => (
    <option key={edit.field} value={edit.field}>
      {edit.label}
    </option>
  ));
  return (
    <span
      data-edits={ADD}
      className={cn(
        SPOT,
        // Alone, its words line up with the title.
        "inline-flex items-center gap-1 px-1.5 text-muted-foreground text-xs leading-[1.375rem] first:-ml-1.5",
      )}
    >
      <PlusIcon aria-hidden className="size-3" />
      <span aria-hidden>{words}</span>
      <select
        ref={opener}
        aria-label={words}
        value=""
        onChange={({ target: { value } }) => {
          const edit = missing.find((e) => e.field === value);
          if (edit) setOpen(edit);
          else writing?.start(value, null);
        }}
        className={OVER}
      >
        <option value="" hidden>
          {words}
        </option>
        {writing ? (
          <>
            {fields.length > 0 ? <optgroup label="Details">{fields}</optgroup> : null}
            <optgroup label="Sections">
              {sections.map(({ field, label }) => (
                <option key={field} value={field}>
                  {label}
                </option>
              ))}
              <option value={NEW_PLACE}>{HEADING}…</option>
            </optgroup>
          </>
        ) : (
          fields
        )}
      </select>
    </span>
  );
}

/** One field to fill in, under the title. */
function AddForm({
  edit,
  data,
  onSet,
  onCancel,
}: {
  edit: FieldEdit;
  data: Record<string, unknown>;
  onSet: (value: Value) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const box = useRef<HTMLFormElement>(null);
  useEffect(() => box.current?.querySelector<HTMLElement>(CONTROLS)?.focus(), []);
  if (edit.kind === "date") return <DayForm edit={edit} value="" named onSet={onSet} onCancel={onCancel} />;
  const typed = edit.kind !== "choice" && edit.kind !== "rating" && edit.kind !== "image";
  return (
    <form
      ref={box}
      className="flex flex-wrap items-center gap-x-4 gap-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        const words = String(new FormData(event.currentTarget).get("words") ?? "").trim();
        if (words === "") return onCancel();
        const names = words.split(",").map((w) => w.trim());
        onSet(edit.kind === "list" ? names.filter(Boolean) : words);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onCancel();
      }}
    >
      <label htmlFor={id} className="text-muted-foreground text-sm">
        {edit.label}
      </label>
      {edit.kind === "image" ? (
        <PictureButton id={id} words="Choose…" onSet={onSet} />
      ) : edit.kind === "rating" ? (
        <PracticeStars
          spec={edit}
          data={data}
          save={async (n) => {
            onSet(n);
            return { ok: true };
          }}
          size="page"
        />
      ) : edit.kind === "choice" ? (
        <select
          id={id}
          defaultValue=""
          onChange={(event) => onSet(event.target.value)}
          className={cn(INPUT, "invalid:text-muted-foreground")}
          required
        >
          <option value="" hidden>
            Choose…
          </option>
          {edit.options.map((option) => (
            <option key={option} value={option}>
              {capital(humanize(option))}
            </option>
          ))}
        </select>
      ) : (
        <input
          id={id}
          name="words"
          type="text"
          autoComplete="off"
          placeholder={HINTS[edit.kind]}
          inputMode={edit.kind === "number" ? "decimal" : edit.kind === "link" ? "url" : undefined}
          className={cn(INPUT, "min-w-0 flex-[0_1_18rem]")}
        />
      )}
      <span className="flex items-center gap-2.5">
        {typed ? (
          <button type="submit" className={buttonClass.outline}>
            Set
          </button>
        ) : null}
        <button type="button" className="link text-sm" onClick={onCancel}>
          Cancel
        </button>
      </span>
    </form>
  );
}
