// Setting a field where it stands on a page. It looks like the page until the person points at it.
import type { FieldEdit } from "@core/vault/view";
import { getField, parseDay } from "@core/vault/view";
import { cn } from "cn";
import { ChevronDownIcon, PlusIcon } from "lucide-react";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { buttonClass } from "../chrome/button.ts";
import { ViewHostContext } from "../host.ts";
import type { PatchFieldFn, PatchResult } from "../types.ts";
import { usePress } from "../use-press.ts";
import { humanize, isPresent } from "../utils/format.ts";
import { PracticeStars } from "./practice.tsx";

type Value = string | number | null;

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
const CONTROLS = "select, button, input, [role=slider]";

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

/** Something to press, with a shade that says it can be. */
const SPOT =
  "can-set relative inline-block max-w-full cursor-pointer rounded-sm transition-colors duration-150 hover:bg-foreground/7 has-[select:focus-visible]:outline-2 has-[select:focus-visible]:outline-ring";
/** Words have no edge of their own, so the shade is a little wider than they are. */
const ROOM = "-mx-1 px-1 align-top";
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
  children: (now?: string) => ReactNode;
}) {
  const edits = useContext(EditsContext);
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
  }
}

interface EditProps<K extends FieldEdit["kind"]> {
  edit: Extract<FieldEdit, { kind: K }>;
  data: Record<string, unknown>;
  save: (value: Value) => Promise<PatchResult>;
  children: (now?: string) => ReactNode;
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

/** Sets a field the note has nothing for, which its page therefore doesn't show. */
export function AddDetail() {
  const edits = useContext(EditsContext);
  const { open, setOpen, opener } = useOpen<EditProps<"date">["edit"], HTMLSelectElement>();
  const { notify } = useContext(ViewHostContext);
  if (!edits || edits.missing.length === 0) return null;
  const { missing } = edits;
  // It was written elsewhere while the form was open.
  if (open && !missing.some(({ field }) => field === open.field)) setOpen(null);
  const add = async (field: string, value: Value) => {
    const result = await edits.save(field, value);
    if (!result.ok) notify(result.message);
  };
  const [only] = missing;
  const words = missing.length === 1 && only ? `Add ${only.label.toLowerCase()}` : "Add detail";
  if (open)
    return (
      <span data-edits={ADD} className="mt-1.5 w-full">
        <DayForm
          edit={open}
          value=""
          named
          onSet={(value) => {
            setOpen(null);
            void add(open.field, value);
          }}
          onCancel={() => setOpen(null)}
        />
      </span>
    );
  return (
    <span
      data-edits={ADD}
      className={cn(
        SPOT,
        "inline-flex items-center gap-1 px-1.5 text-muted-foreground text-xs leading-[1.375rem]",
      )}
    >
      <PlusIcon aria-hidden className="size-3" />
      <span aria-hidden>{words}</span>
      <select
        ref={opener}
        aria-label={words}
        value=""
        onChange={({ target: { value } }) => {
          const [at = 0, chosen] = value.split(":").map(Number);
          const edit = missing[at];
          if (!edit) return;
          if (edit.kind === "date") setOpen(edit);
          else if (chosen !== undefined)
            void add(edit.field, edit.kind === "rating" ? chosen : (edit.options[chosen] ?? null));
        }}
        className={OVER}
      >
        <option value="" hidden>
          {words}
        </option>
        {missing.map((edit, at) =>
          edit.kind === "date" ? (
            <option key={edit.field} value={at}>
              {edit.label}…
            </option>
          ) : (
            <optgroup key={edit.field} label={edit.label}>
              {edit.kind === "rating"
                ? Array.from({ length: edit.max }, (_, i) => edit.max - i).map((n) => (
                    <option key={n} value={`${at}:${n}`}>
                      {n === 1 ? "1 star" : `${n} stars`}
                    </option>
                  ))
                : edit.options.map((option, i) => (
                    <option key={option} value={`${at}:${i}`}>
                      {capital(humanize(option))}
                    </option>
                  ))}
            </optgroup>
          ),
        )}
      </select>
    </span>
  );
}
