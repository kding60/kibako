"use client";

import { ChevronRightIcon, CircleAlertIcon, PlusIcon, XIcon } from "lucide-react";
import { useContext, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Pill } from "@/components/views/fields/badge";
import { Star } from "@/components/views/fields/rating";
import type { FieldError } from "@/lib/actions/result";
import { cn } from "@/lib/utils";
import { type FormSectionModel, hasContent, pruneEmpty } from "@/lib/view-utils/form-layout";
import { capitalizeFirst, humanize } from "@/lib/view-utils/format";
import { isPlainObject, jsonEqual } from "@/lib/view-utils/objects";
import {
  cleanRecord,
  effectiveNode,
  fieldHint,
  fieldKind,
  fieldLabel,
  isPhotoNode,
  joinPointer,
  plainError,
  pointerLabel,
  properties,
  requiredKeys,
  type SchemaNode,
  singularLabel,
  splitPastedLines,
} from "@/lib/view-utils/schema-form";
import { PhotoField, PhotoFieldContext, type PhotoFieldOptions } from "./photo-field";

export interface SchemaFormProps {
  /** Pack JSON Schema (input view) from RecordService.getSchema. */
  schema: SchemaNode;
  initialValues: Record<string, unknown>;
  /** Called with cleaned values (empty optional fields removed). */
  onSubmit: (values: Record<string, unknown>) => void;
  onCancel?: () => void;
  submitLabel: string;
  pending?: boolean;
  /** Server validation errors, keyed by JSON Pointer into the data. */
  errors?: FieldError[];
  /** Extra content above the buttons (e.g. "create anyway" prompt). */
  notice?: React.ReactNode;
  /** The pack's own hints for people, by top-level field; others are derived from the schema text. */
  hints?: Record<string, string>;
  /**
   * The pack's `keywordFields`: values the pack stores lowercase whatever casing is sent ("thai").
   * The form shows them capitalised like the rest of the dashboard; a value left as shown is
   * submitted exactly as stored, so saving an untouched form changes nothing.
   */
  keywordFields?: readonly string[];
  /** The pack's form layout (`resolveFormSections`). Without it: every field, in schema order. */
  sections?: readonly FormSectionModel[];
  /**
   * "quick" (the New sheet): essential sections open, the others as named disclosures, and required
   * lists start with one empty row. "full" (edit): every section open, except a `collapsed` one that
   * holds nothing.
   */
  variant?: "quick" | "full";
  /** Section edit: render only this section (by id). */
  only?: string;
  /** Level of the section headings (2 under a page title, 3 under a sheet title). */
  headingLevel?: 2 | 3;
  /** An index of the sections beside the form from `lg` up, with the number of problems in each. */
  index?: boolean;
  /** Told whenever the form gains or loses unsaved work (for discard prompts and leave guards). */
  onDirtyChange?: (dirty: boolean) => void;
  /** On mount, add a row to this list ("/touchpoints") and focus it. */
  addRow?: string;
  /**
   * Photo uploads (spec 07): storage use and the field holding the record's title (a new photo's
   * description starts as it). Without this, photo fields are not shown (and keep their values).
   */
  photos?: Omit<PhotoFieldOptions, "title"> & { titleField?: string };
}

/** Keyword strings as shown in their inputs ("thai" → "Thai"). Lists are capitalised by their chips. */
function shownValues(
  initial: Record<string, unknown>,
  keywordFields: readonly string[],
): Record<string, unknown> {
  const shown = structuredClone(initial);
  for (const key of keywordFields) {
    const value = shown[key];
    if (typeof value === "string") shown[key] = capitalizeFirst(value);
  }
  return shown;
}

/** A new record's required lists (ingredients, steps) start with one empty row to type into. */
function withStarterRows(schema: SchemaNode, values: Record<string, unknown>): Record<string, unknown> {
  const out = { ...values };
  const required = requiredKeys(schema);
  for (const [name, node] of properties(schema)) {
    if (out[name] !== undefined) continue;
    const kind = fieldKind(name, node);
    // A choice with a default ("finished") starts on it, so the form shows what saving will store
    // (and in the record's own words, "Read"), not "Not set".
    const def = effectiveNode(node).default;
    if (kind.kind === "enum" && typeof def === "string" && kind.options.includes(def)) {
      out[name] = def;
      continue;
    }
    if (!required.has(name)) continue;
    if (kind.kind === "object_list") out[name] = [{}];
    else if (kind.kind === "string_list") out[name] = [""];
  }
  return out;
}

const inputClass = "field";

/**
 * A rating as a row of stars: native radios (arrow keys move between them), each shown as a star,
 * with "Clear" to remove it. Hovering previews the stars up to the pointer.
 */
function RatingInput({
  id,
  name,
  label,
  max,
  value,
  onChange,
  ...aria
}: {
  id: string;
  name: string;
  label: string;
  max: number;
  value: unknown;
  onChange: (v: unknown) => void;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
}) {
  const current = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : 0;
  const [hover, setHover] = useState(0);
  const shown = hover || current;
  const group = useRef<HTMLFieldSetElement>(null);
  // The field's visible label points at the chosen star (or the first), so clicking it focuses the
  // group like any other field's label.
  const labelled = current >= 1 && current <= max ? current : 1;
  return (
    <fieldset ref={group} {...aria} className="flex min-h-9 items-center gap-3">
      <legend className="sr-only">{label}</legend>
      <div className="flex items-center" onPointerLeave={() => setHover(0)}>
        {Array.from({ length: max }, (_, i) => {
          const n = i + 1;
          return (
            <label
              key={n}
              onPointerEnter={() => setHover(n)}
              className="cursor-pointer rounded-sm p-1 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring"
            >
              <input
                id={n === labelled ? id : undefined}
                type="radio"
                name={name}
                value={n}
                checked={current === n}
                onChange={() => onChange(n)}
                className="sr-only"
              />
              <span className="sr-only">{n === 1 ? "1 star" : `${n} stars`}</span>
              <Star filled={n <= shown} className="size-5" />
            </label>
          );
        })}
      </div>
      {current > 0 ? (
        <button
          type="button"
          onClick={() => {
            onChange(undefined);
            // The button goes with the rating: keep focus in the field, on the first star.
            group.current?.querySelector<HTMLInputElement>('input[type="radio"]')?.focus();
          }}
          className="text-muted-foreground text-sm underline-offset-4 hover:text-foreground hover:underline"
        >
          Clear
        </button>
      ) : null}
    </fieldset>
  );
}

/** A stored enum value as an option label: "in_person" → "In person". The value itself is unchanged. */
function optionLabel(value: string): string {
  const text = humanize(value);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "Emails, phone, links": what a folded section holds, in running text. */
function fieldList(names: readonly string[], schema: SchemaNode): string {
  const nodes = new Map(properties(schema));
  return names
    .map((n, i) => {
      const label = fieldLabel(n, nodes.get(n));
      // Keep acronyms ("URL") and the first word as written.
      return i === 0 || /^[A-Z]{2}/.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1);
    })
    .join(", ");
}

/** "Follow ups" and "Follow-ups" name the same thing. */
function sameWords(a: string, b: string): boolean {
  const words = (x: string) =>
    x
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  return words(a) === words(b);
}

/** Focus the control for a JSON Pointer, or the nearest thing that holds it (a list's Add button). */
function focusPointer(form: HTMLFormElement | null, pointer: string): void {
  if (!form) return;
  let p = pointer;
  while (p !== "") {
    const target =
      form.querySelector<HTMLElement>(`[name="${CSS.escape(p.slice(1))}"]`) ??
      form
        .querySelector(`[data-pointer="${CSS.escape(p)}"]`)
        ?.querySelector<HTMLElement>("input, textarea, select, button");
    if (target) {
      target.focus();
      return;
    }
    p = p.slice(0, p.lastIndexOf("/"));
  }
}

/** Form generated from a pack's JSON Schema (spec 05 §4), grouped by the pack's form layout. */
export function SchemaForm({
  schema,
  initialValues,
  onSubmit,
  onCancel,
  submitLabel,
  pending,
  errors = [],
  notice,
  hints,
  keywordFields = [],
  sections: layout,
  variant = "full",
  only,
  headingLevel = 2,
  index = false,
  onDirtyChange,
  addRow,
  photos,
}: SchemaFormProps) {
  const [baseline] = useState(() => {
    const shown = shownValues(initialValues, keywordFields);
    return variant === "quick" ? withStarterRows(schema, shown) : shown;
  });
  const [values, setValues] = useState<Record<string, unknown>>(baseline);
  const required = requiredKeys(schema);
  const nodes = new Map(properties(schema));
  // Without upload options a photo field is not shown, and a section holding only photos goes too.
  const shownField = (f: string) => photos !== undefined || !isPhotoNode(nodes.get(f) ?? {});
  const allSections: readonly FormSectionModel[] = (
    layout ?? [{ id: "fields", title: "", fields: [...nodes.keys()], essential: true, collapsed: false }]
  )
    .map((s) => (s.fields.every(shownField) ? s : { ...s, fields: s.fields.filter(shownField) }))
    .filter((s) => s.fields.length > 0);
  // A section for one kind (a book's series) shows while the record is that kind, or while it still
  // holds something, so a value left from another kind can be seen and cleared.
  const shownSection = (s: FormSectionModel) =>
    !s.when ||
    (typeof values[s.when.field] === "string" && s.when.in.includes(values[s.when.field] as string)) ||
    s.fields.some((f) => hasContent(values[f]));
  const sections = only ? allSections.filter((s) => s.id === only) : allSections.filter(shownSection);
  // The section's words for the record's current value ("Author" for a book's creator).
  const variantOf = (section: FormSectionModel) => {
    const v = section.variants;
    const value = v ? values[v.field] : undefined;
    return v && typeof value === "string" && Object.hasOwn(v.values, value) ? v.values[value] : undefined;
  };

  const byPointer = new Map<string, string[]>();
  for (const e of errors) byPointer.set(e.path, [...(byPointer.get(e.path) ?? []), e.message]);
  // The summary lists problems in the order the fields appear, not the order the server found them.
  const fieldOrder = allSections.flatMap((s) => s.fields);
  const topKey = (path: string) => path.split("/")[1]?.replaceAll("~1", "/").replaceAll("~0", "~") ?? "";
  const rank = (path: string) => {
    const i = fieldOrder.indexOf(topKey(path));
    return i === -1 ? fieldOrder.length : i;
  };
  const sortedErrors = errors
    .map((e, i) => ({ e, i }))
    .sort((a, b) => rank(a.e.path) - rank(b.e.path) || a.i - b.i);
  const problems = new Map<string, number>();
  for (const e of errors) {
    const section = allSections.find((s) => s.fields.includes(topKey(e.path)));
    if (section) problems.set(section.id, (problems.get(section.id) ?? 0) + 1);
  }

  // Which sections are open. Quick: the essentials. Full: all but a collapsed one that is empty.
  // A section with a problem is always open, so its field can be seen and focused.
  const [opened, setOpened] = useState<ReadonlySet<string>>(
    () =>
      new Set(
        allSections
          .filter((s) =>
            variant === "quick" ? s.essential : !s.collapsed || s.fields.some((f) => hasContent(baseline[f])),
          )
          .map((s) => s.id),
      ),
  );
  const isOpen = (id: string) => only === id || opened.has(id) || (problems.get(id) ?? 0) > 0;
  const toggle = (id: string, open: boolean) =>
    setOpened((prev) => {
      const next = new Set(prev);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });

  // After a rejected save, move focus to the first field that needs fixing (the summary above is
  // announced as an alert). `errors` is a new array per submit, so this runs once per attempt.
  const formRef = useRef<HTMLFormElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per rejected save, not per render
  useEffect(() => {
    if (errors.length === 0) return;
    const first = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (first) first.focus();
    else if (sortedErrors[0]) focusPointer(formRef.current, sortedErrors[0].e.path);
    else formRef.current?.querySelector<HTMLElement>('[role="alert"]')?.focus();
  }, [errors]);

  // A shortcut into one list ("Add a touchpoint"): add the row through the list's own button, which
  // also focuses its first field.
  useEffect(() => {
    if (!addRow) return;
    formRef.current
      ?.querySelector<HTMLButtonElement>(`button[data-add-row="${CSS.escape(addRow)}"]`)
      ?.click();
  }, [addRow]);

  // Unsaved work: anything entered that differs from what the form opened with. Blank rows and
  // untouched switches do not count.
  const dirty = !pending && !jsonEqual(pruneEmpty(values), pruneEmpty(baseline));
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  // Closing the tab or reloading with edits not yet saved asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const H = headingLevel === 3 ? "h3" : "h2";
  const fieldsOf = (section: FormSectionModel) =>
    section.fields.flatMap((name) => {
      const node = nodes.get(name);
      if (!node) return [];
      const variant = variantOf(section);
      const label = variant?.labels?.[name] ?? fieldLabel(name, node);
      return [
        <FieldEditor
          key={name}
          name={name}
          node={node}
          pointer={joinPointer("", name)}
          required={required.has(name)}
          value={values[name]}
          onChange={(v) => setValues((prev) => ({ ...prev, [name]: v }))}
          errors={byPointer}
          hint={hints?.[name]}
          label={label}
          optionLabels={variant?.options?.[name]}
          keyword={keywordFields.includes(name)}
          // A field named like its section ("Ingredients" under "Ingredients") does not repeat it,
          // when it is the section's only field; beside others it keeps its label.
          solo={section.title !== "" && section.fields.length === 1 && sameWords(label, section.title)}
        />,
      ];
    });

  const essentials = variant === "quick" && !only ? sections.filter((s) => s.essential) : sections;
  const extras = variant === "quick" && !only ? sections.filter((s) => !s.essential) : [];
  const titled = sections.some((s) => s.title !== "");

  const titleValue = photos?.titleField ? values[photos.titleField] : undefined;
  const photoOptions: PhotoFieldOptions | null = photos
    ? { ...photos, title: typeof titleValue === "string" ? titleValue : "" }
    : null;

  const body = (
    <PhotoFieldContext value={photoOptions}>
      <form
        ref={formRef}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          // The Save button stays focusable while saving, so Enter in a field could submit twice.
          if (pending) return;
          const cleaned = cleanRecord(values);
          // An untouched keyword goes back as stored, not as displayed.
          const shown = shownValues(initialValues, keywordFields);
          for (const key of keywordFields) {
            if (typeof values[key] === "string" && values[key] === shown[key]) {
              cleaned[key] = initialValues[key];
            }
          }
          // A section edit submits every field too: the ones not shown still hold their stored values,
          // so the edit's merge patch carries only what changed.
          onSubmit(cleaned);
        }}
        className="@container flex min-w-0 flex-col gap-8"
      >
        {errors.length > 0 ? (
          <div
            role="alert"
            tabIndex={-1}
            className="rounded-md border border-destructive/50 px-3.5 py-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <p className="font-semibold text-destructive">Fix these fields and save again:</p>
            <ul className="mt-1 list-disc pl-5 marker:text-destructive">
              {sortedErrors.map(({ e, i }) => (
                <li key={i}>
                  {/* Each problem takes you to its field (GOV.UK error summary). */}
                  <button
                    type="button"
                    className="link text-left font-medium"
                    onClick={() => focusPointer(formRef.current, e.path)}
                  >
                    {pointerLabel(e.path)}
                  </button>
                  : {plainError(e.message)}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {essentials.map((section, i) => (
          <FormSection
            key={section.id}
            first={i === 0}
            section={section}
            H={H}
            // Section edit: the page heading already names the section.
            titled={titled && !only}
            open={isOpen(section.id)}
            // Full form: a collapsed section folds; quick form: the essentials stay open.
            collapsible={variant === "full" && section.collapsed && !only}
            onToggle={(open) => toggle(section.id, open)}
            summary={fieldList(section.fields, schema)}
            filled={section.fields.some((f) => hasContent(values[f]))}
          >
            {fieldsOf(section)}
          </FormSection>
        ))}
        {extras.length > 0 ? (
          <div className="flex flex-col">
            {extras.map((section) => (
              <FormSection
                key={section.id}
                first={false}
                section={section}
                H={H}
                titled
                open={isOpen(section.id)}
                collapsible
                onToggle={(open) => toggle(section.id, open)}
                summary={fieldList(section.fields, schema)}
                filled={section.fields.some((f) => hasContent(values[f]))}
              >
                {fieldsOf(section)}
              </FormSection>
            ))}
          </div>
        ) : null}
        {notice}
        <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap gap-2 border-rule border-t bg-(--form-surface,var(--background)) px-1 py-3.5">
          <Button type="submit" busy={pending}>
            {pending ? "Saving…" : submitLabel}
          </Button>
          {onCancel ? (
            <Button type="button" variant="ghost" onClick={onCancel} busy={pending}>
              Cancel
            </Button>
          ) : null}
        </div>
      </form>
    </PhotoFieldContext>
  );

  if (!index || only || !titled) return body;
  return (
    <div className="lg:grid lg:grid-cols-[11rem_minmax(0,1fr)] lg:gap-x-12">
      <nav aria-label="Sections of this form" className="hidden lg:block">
        <ul className="sticky top-8 flex flex-col gap-0.5 text-sm">
          {sections.map((s) => {
            const n = problems.get(s.id) ?? 0;
            return (
              <li key={s.id}>
                <a
                  href={`#section-${s.id}`}
                  onClick={() => toggle(s.id, true)}
                  className="-mx-2 flex min-h-8 flex-col justify-center rounded-md px-2 py-1 text-muted-foreground outline-none transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span>{s.title}</span>
                  {n > 0 ? (
                    <span className="flex items-center gap-1 font-medium text-destructive text-xs">
                      <CircleAlertIcon aria-hidden className="size-3.5" />
                      {n === 1 ? "1 to fix" : `${n} to fix`}
                    </span>
                  ) : null}
                </a>
              </li>
            );
          })}
        </ul>
      </nav>
      {body}
    </div>
  );
}

/**
 * One titled group of fields. A collapsible one is a disclosure: its heading holds the button
 * (`aria-expanded`), and while closed it says what it holds ("Emails, phone, links").
 */
function FormSection({
  first,
  section,
  H,
  titled,
  open,
  collapsible,
  onToggle,
  summary,
  filled,
  children,
}: {
  /** The first section has no rule above it. */
  first: boolean;
  section: FormSectionModel;
  H: "h2" | "h3";
  titled: boolean;
  open: boolean;
  collapsible: boolean;
  onToggle: (open: boolean) => void;
  summary: string;
  filled: boolean;
  children: React.ReactNode;
}) {
  const headingId = useId();
  const bodyId = useId();
  if (!titled || section.title === "") return <div className="flex flex-col gap-6">{children}</div>;
  return (
    <section
      id={`section-${section.id}`}
      aria-labelledby={headingId}
      className={cn(
        "flex scroll-mt-6 flex-col",
        !first && "border-rule border-t",
        collapsible ? "py-1" : cn("gap-5", !first && "pt-7"),
        collapsible && open && "gap-5 pb-4",
      )}
    >
      {collapsible ? (
        <H id={headingId} className="m-0">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => onToggle(!open)}
            className="group -mx-2 flex w-[calc(100%+1rem)] items-start gap-3 rounded-md px-2 py-3 text-left outline-none transition-colors hover:bg-secondary/60 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronRightIcon
              aria-hidden
              className={cn(
                "mt-1 size-4 shrink-0 text-muted-foreground transition-transform duration-150",
                open && "rotate-90",
              )}
            />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="font-heading font-medium text-foreground text-lg leading-snug">
                {section.title}
              </span>
              {!open ? (
                <span className="font-normal font-sans text-muted-foreground text-xs">
                  {section.description ? `${section.description} ` : ""}
                  {summary}
                  {filled ? " · filled in" : ""}
                </span>
              ) : null}
            </span>
          </button>
        </H>
      ) : (
        <div className="flex flex-col gap-1">
          <H id={headingId} className="font-heading font-medium text-lg leading-snug">
            {section.title}
          </H>
          {section.description ? (
            <p className="text-muted-foreground text-sm">{section.description}</p>
          ) : null}
        </div>
      )}
      {collapsible ? (
        <div id={bodyId} hidden={!open} className="flex flex-col gap-6">
          {open ? (
            <>
              {section.description ? (
                <p className="-mt-3 pl-7 text-muted-foreground text-sm">{section.description}</p>
              ) : null}
              {children}
            </>
          ) : null}
        </div>
      ) : (
        children
      )}
    </section>
  );
}

interface EditorProps {
  name: string;
  node: SchemaNode;
  pointer: string;
  required: boolean;
  value: unknown;
  onChange: (value: unknown) => void;
  errors: Map<string, string[]>;
  /** Compact layout inside repeatable rows (label hidden, shown as placeholder). */
  compact?: boolean;
  /** Label above the control, no hint (fields of a nested object). */
  stacked?: boolean;
  /** Hint written for people; replaces the one derived from the schema description. */
  hint?: string;
  /** A case-insensitive keyword field (stored lowercase by the pack). */
  keyword?: boolean;
  /**
   * Compact only, in a row that stacks on a narrow form: "lead" is the row's main field (its own
   * line), "detail" one of the fields sharing the line below it.
   */
  slot?: "lead" | "detail";
  /** The only field of a section named like it: the section heading stands in for the label. */
  solo?: boolean;
  /** The label in place of the one derived from the field's name ("Author" for a book's creator). */
  label?: string;
  /** Words for an enum's options in place of the humanised values ("Want to read"). */
  optionLabels?: Record<string, string>;
}

function FieldErrors({ id, messages }: { id: string; messages: string[] | undefined }) {
  if (!messages?.length) return null;
  return (
    <p id={id} className="font-medium text-destructive text-xs">
      {messages.map(plainError).join(" ")}
    </p>
  );
}

function FieldEditor(props: EditorProps) {
  const {
    name,
    node,
    pointer,
    required,
    value,
    onChange,
    errors,
    compact,
    stacked,
    hint,
    keyword,
    slot,
    solo,
    optionLabels,
  } = props;
  const id = useId();
  const photoOptions = useContext(PhotoFieldContext);
  const kind = fieldKind(name, node);
  const label = props.label ?? fieldLabel(name, node);
  const messages = errors.get(pointer);
  const errId = `${id}-err`;
  const maxLength = effectiveNode(node).maxLength;
  // A few characters at most ("tbsp", "g"): a narrow fixed box in a compact row, like a number.
  const short = kind.kind === "string" && typeof maxLength === "number" && maxLength <= 40;
  const description = compact || stacked ? undefined : (hint ?? fieldHint(node.description));
  const hintId = `${id}-hint`;
  const common = {
    id,
    "aria-invalid": messages ? true : undefined,
    // The hint and, when there is one, the error are read after the label.
    "aria-describedby":
      [description ? hintId : null, messages ? errId : null].filter(Boolean).join(" ") || undefined,
  } as const;
  // Plain inputs only: a real name, and no browser autofill (this is record data, not a profile).
  const native = {
    name: pointer.slice(1),
    autoComplete: "off",
    "aria-required": required || undefined,
  } as const;

  const labelEl = (
    <label htmlFor={id} className={cn("font-semibold text-sm", (compact || solo) && "sr-only")}>
      {label}
      {required ? <span className="font-normal text-muted-foreground text-xs"> (required)</span> : null}
    </label>
  );

  let control: React.ReactNode;
  switch (kind.kind) {
    case "photo":
      // Uploads are offered where the form says so (edit page, New sheet); elsewhere the stored
      // value is kept untouched and nothing is shown.
      if (!photoOptions || compact || stacked) return null;
      return (
        <PhotoField
          value={value}
          onChange={onChange}
          pointer={pointer}
          label={label}
          errors={errors}
          options={photoOptions}
        />
      );
    case "enum":
      control = (
        <select
          {...common}
          {...native}
          className={cn(inputClass, compact ? "w-36" : "max-w-64")}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value === "" ? undefined : e.target.value)}
        >
          <option value="">{required ? "Choose…" : "Not set"}</option>
          {kind.options.map((o) => (
            <option key={o} value={o}>
              {optionLabels?.[o] ?? optionLabel(o)}
            </option>
          ))}
        </select>
      );
      break;
    case "string":
      control = kind.multiline ? (
        <textarea
          {...common}
          {...native}
          rows={compact ? 2 : 5}
          className={cn(inputClass, "resize-y", compact && "basis-full")}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input
          {...common}
          {...native}
          type={kind.inputType === "url" ? "url" : "text"}
          inputMode={kind.inputType === "url" ? "url" : undefined}
          spellCheck={kind.inputType === "text" ? undefined : false}
          placeholder={kind.inputType === "date" ? "YYYY-MM-DD" : compact ? label : undefined}
          className={cn(
            inputClass,
            kind.inputType === "date" && (compact ? "tabular w-36" : "tabular max-w-44"),
          )}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
        />
      );
      break;
    case "number":
      control = (
        <input
          {...common}
          {...native}
          type="number"
          inputMode={kind.integer ? "numeric" : "decimal"}
          step={kind.integer ? 1 : "any"}
          placeholder={compact ? label : undefined}
          className={cn(
            inputClass,
            "tabular",
            compact ? (slot ? "w-[5.5rem] @lg:w-24" : "w-24") : stacked ? "w-full" : "max-w-28",
          )}
          value={typeof value === "number" && Number.isFinite(value) ? value : ""}
          onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
        />
      );
      break;
    case "rating":
      control = (
        <RatingInput
          {...common}
          name={native.name}
          label={label}
          max={kind.max}
          value={value}
          onChange={onChange}
        />
      );
      break;
    case "boolean":
      return (
        <div
          data-pointer={pointer}
          className={cn(
            "flex flex-col gap-1",
            compact ? "self-center" : "@2xl:grid @2xl:grid-cols-[12rem_minmax(0,1fr)] @2xl:gap-x-8",
          )}
        >
          <div className={cn("flex min-h-9 items-center gap-2.5", !compact && "@2xl:col-start-2")}>
            <Switch
              id={id}
              checked={value === true}
              onCheckedChange={(checked) => onChange(checked)}
              aria-label={label}
              aria-describedby={hint && !compact ? hintId : undefined}
            />
            <label htmlFor={id} className={cn("text-sm", !compact && "font-semibold")}>
              {label}
            </label>
          </div>
          {/* A switch mostly names itself: only a hint the pack wrote for people is shown. */}
          {hint && !compact ? (
            <p id={hintId} className="text-muted-foreground text-xs @2xl:col-start-2">
              {hint}
            </p>
          ) : null}
          <FieldErrors id={errId} messages={messages} />
        </div>
      );
    case "tags":
      control = <TagInput {...common} label={label} value={value} onChange={onChange} keyword={keyword} />;
      break;
    case "string_list":
      control = (
        <StringListEditor label={label} value={value} onChange={onChange} pointer={pointer} errors={errors} />
      );
      break;
    case "object_list":
      control = (
        <ObjectListEditor
          label={label}
          item={kind.item}
          value={value}
          onChange={onChange}
          pointer={pointer}
          errors={errors}
        />
      );
      break;
    case "object": {
      const obj = isPlainObject(value) ? value : {};
      const req = requiredKeys(kind.node);
      return (
        <fieldset
          data-pointer={pointer}
          className={cn("grid min-w-0 gap-x-8 gap-y-2", !solo && "@2xl:grid-cols-[12rem_minmax(0,1fr)]")}
        >
          <legend className="sr-only">{label}</legend>
          {solo ? null : (
            <div aria-hidden className="flex flex-col gap-0.5 @2xl:pt-0.5">
              <span className="font-semibold text-sm">{label}</span>
              {description ? <span className="text-muted-foreground text-xs">{description}</span> : null}
            </div>
          )}
          <div className="grid min-w-0 grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-3">
            <div className="col-span-full empty:hidden">
              <FieldErrors id={errId} messages={messages} />
            </div>
            {properties(kind.node).map(([k, n]) => (
              <FieldEditor
                key={k}
                name={k}
                node={n}
                pointer={joinPointer(pointer, k)}
                required={req.has(k)}
                value={obj[k]}
                onChange={(v) => onChange({ ...obj, [k]: v })}
                errors={errors}
                stacked
              />
            ))}
          </div>
        </fieldset>
      );
    }
    default:
      return null;
  }

  return (
    <div
      data-pointer={pointer}
      className={cn(
        "min-w-0",
        solo
          ? "-mt-2 flex flex-col gap-2"
          : compact
            ? kind.kind === "string" && kind.multiline
              ? "basis-full"
              : kind.kind === "string" && kind.inputType === "text"
                ? slot === "lead"
                  ? "basis-full @lg:min-w-32 @lg:flex-1 @lg:basis-0"
                  : slot === "detail"
                    ? short
                      ? "w-16 shrink-0 @lg:w-24"
                      : "min-w-0 flex-1 @lg:min-w-32"
                    : // Wide enough to read; a switch beside it ("Purchased") drops below on a phone.
                      "min-w-48 flex-1"
                : "shrink-0"
            : stacked
              ? "flex flex-col gap-1"
              : "grid gap-x-8 gap-y-1.5 @2xl:grid-cols-[12rem_minmax(0,1fr)]",
      )}
    >
      {compact ? (
        labelEl
      ) : (
        <div className={cn("flex flex-col gap-0.5", !stacked && !solo && "@2xl:pt-[0.4375rem]")}>
          {labelEl}
          {description ? (
            <p id={hintId} className="text-muted-foreground text-xs">
              {description}
            </p>
          ) : null}
        </div>
      )}
      <div className="flex min-w-0 flex-col gap-1">
        {control}
        <FieldErrors id={errId} messages={messages} />
      </div>
    </div>
  );
}

function TagInput({
  id,
  label,
  value,
  onChange,
  keyword,
  ...aria
}: {
  id: string;
  label: string;
  value: unknown;
  onChange: (v: unknown) => void;
  /** Stored lowercase by the pack: "Quick" is the same tag as "quick". */
  keyword?: boolean;
  "aria-invalid"?: true;
  "aria-describedby"?: string | undefined;
}) {
  const tags = Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const commit = () => {
    const t = draft.trim();
    const same = (a: string) => (keyword ? a.toLowerCase() === t.toLowerCase() : a === t);
    if (t !== "" && !tags.some(same)) onChange([...tags, t]);
    setDraft("");
  };
  return (
    <div className={cn(inputClass, "flex flex-wrap items-center gap-1.5")}>
      {tags.map((t) => (
        // The same chip as everywhere else (capitalised for display; the stored value is untouched),
        // with a 24px remove button inside it.
        <Pill key={t} className="inline-flex h-6 items-center gap-0.5 overflow-visible pr-0 leading-none">
          <span className="inline-block min-w-0 truncate first-letter:uppercase">{t}</span>
          <button
            type="button"
            className="flex size-6 shrink-0 items-center justify-center rounded-sm text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            onClick={() => {
              onChange(tags.filter((x) => x !== t));
              inputRef.current?.focus();
            }}
          >
            <XIcon aria-hidden className="size-3" />
            <span className="sr-only">Remove {t}</span>
          </button>
        </Pill>
      ))}
      <input
        ref={inputRef}
        id={id}
        {...aria}
        autoComplete="off"
        enterKeyHint="enter"
        className="min-h-6 min-w-24 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
        placeholder={tags.length === 0 ? "Type and press Enter…" : "Add another…"}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            commit();
          } else if (e.key === "Backspace" && draft === "" && tags.length > 0) {
            onChange(tags.slice(0, -1));
          }
        }}
      />
    </div>
  );
}

/**
 * Keyboard focus for a repeatable list: a new row's first field takes focus, and removing a row
 * (which unmounts the button that had focus) hands it to the "Add" button instead of the page top.
 */
function useRowFocus(count: number) {
  const listRef = useRef<HTMLOListElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const focusNew = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when a row was added
  useEffect(() => {
    if (!focusNew.current) return;
    focusNew.current = false;
    listRef.current?.lastElementChild?.querySelector<HTMLElement>("input, textarea, select")?.focus();
  }, [count]);
  return {
    listRef,
    addRef,
    focusNewRow: () => {
      focusNew.current = true;
    },
    focusAfterRemove: () => addRef.current?.focus(),
  };
}

function RowShell({
  index,
  label,
  onRemove,
  children,
}: {
  index: number;
  label: string;
  onRemove: () => void;
  children: React.ReactNode;
}) {
  return (
    <li className="flex items-start gap-2">
      <span aria-hidden className="tabular w-5 pt-2.5 text-right text-muted-foreground text-xs">
        {index + 1}
      </span>
      <div className="flex min-w-0 flex-1 flex-wrap gap-2">{children}</div>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={onRemove}
        className="text-muted-foreground sm:mt-0.5"
      >
        <XIcon aria-hidden />
        <span className="sr-only">
          Remove {label} {index + 1}
        </span>
      </Button>
    </li>
  );
}

function StringListEditor({
  label,
  value,
  onChange,
  pointer,
  errors,
}: {
  label: string;
  value: unknown;
  onChange: (v: unknown) => void;
  pointer: string;
  errors: Map<string, string[]>;
}) {
  const items = Array.isArray(value) ? value.map((v) => (typeof v === "string" ? v : "")) : [];
  const listId = useId();
  const { listRef, addRef, focusNewRow, focusAfterRemove } = useRowFocus(items.length);
  return (
    <div className="flex flex-col gap-2">
      <ol ref={listRef} className="flex flex-col gap-2">
        {items.map((item, i) => {
          const msgs = errors.get(joinPointer(pointer, i));
          return (
            <RowShell
              // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional (controlled inputs)
              key={i}
              index={i}
              label={label}
              onRemove={() => {
                onChange(items.filter((_, j) => j !== i));
                focusAfterRemove();
              }}
            >
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <textarea
                  aria-label={`${label} ${i + 1}`}
                  aria-invalid={msgs ? true : undefined}
                  aria-describedby={msgs ? `${listId}-err-${i}` : undefined}
                  name={`${pointer.slice(1)}/${i}`}
                  autoComplete="off"
                  rows={2}
                  className={cn(inputClass, "resize-y")}
                  value={item}
                  onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))}
                  // Pasting several lines into an empty step makes one step per line (as when copying
                  // a method from a web page); numbering like "1." or "2)" is left behind.
                  onPaste={(e) => {
                    if (item.trim() !== "") return;
                    const lines = splitPastedLines(e.clipboardData.getData("text"));
                    if (lines.length < 2) return;
                    e.preventDefault();
                    onChange([...items.slice(0, i), ...lines, ...items.slice(i + 1)]);
                  }}
                />
                {msgs ? (
                  <p id={`${listId}-err-${i}`} className="font-medium text-destructive text-xs">
                    {msgs.map(plainError).join(" ")}
                  </p>
                ) : null}
              </div>
            </RowShell>
          );
        })}
      </ol>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="self-start"
        ref={addRef}
        onClick={() => {
          onChange([...items, ""]);
          focusNewRow();
        }}
      >
        <PlusIcon aria-hidden /> Add {singularLabel(label) === "instruction" ? "step" : singularLabel(label)}
      </Button>
    </div>
  );
}

function ObjectListEditor({
  label,
  item,
  value,
  onChange,
  pointer,
  errors,
}: {
  label: string;
  item: SchemaNode;
  value: unknown;
  onChange: (v: unknown) => void;
  pointer: string;
  errors: Map<string, string[]>;
}) {
  const rows = Array.isArray(value) ? value.map((v) => (isPlainObject(v) ? v : {})) : [];
  const req = requiredKeys(item);
  const props = properties(item);
  // Rows of three or more fields that start with a name (ingredients: item, quantity, unit, note)
  // do not fit on one line of a phone. There the name takes the first line and the details share
  // the second, each at a fixed share of the width; from @lg up it is one line again.
  const [first] = props;
  const firstKind = first ? fieldKind(first[0], first[1]) : undefined;
  const stacks =
    props.length >= 3 &&
    firstKind?.kind === "string" &&
    !firstKind.multiline &&
    firstKind.inputType === "text";
  const editor = (
    [k, n]: [string, SchemaNode],
    row: Record<string, unknown>,
    i: number,
    slot?: "lead" | "detail",
  ) => (
    <FieldEditor
      key={k}
      name={k}
      node={n}
      pointer={joinPointer(joinPointer(pointer, i), k)}
      required={req.has(k)}
      value={row[k]}
      onChange={(v) => onChange(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)))}
      errors={errors}
      compact
      slot={slot}
    />
  );
  const { listRef, addRef, focusNewRow, focusAfterRemove } = useRowFocus(rows.length);
  return (
    <div className="flex flex-col gap-2">
      <ol ref={listRef} className={cn("flex flex-col gap-2", stacks && "gap-3.5 @lg:gap-2")}>
        {rows.map((row, i) => {
          return (
            <RowShell
              // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional (controlled inputs)
              key={i}
              index={i}
              label={label}
              onRemove={() => {
                onChange(rows.filter((_, j) => j !== i));
                focusAfterRemove();
              }}
            >
              {stacks && first ? (
                <>
                  {editor(first, row, i, "lead")}
                  <div className="flex min-w-0 basis-full items-start gap-2 @lg:contents">
                    {props.slice(1).map((p) => editor(p, row, i, "detail"))}
                  </div>
                </>
              ) : (
                props.map((p) => editor(p, row, i))
              )}
            </RowShell>
          );
        })}
      </ol>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="self-start"
        ref={addRef}
        data-add-row={pointer}
        onClick={() => {
          onChange([...rows, {}]);
          focusNewRow();
        }}
      >
        <PlusIcon aria-hidden /> Add {singularLabel(label)}
      </Button>
    </div>
  );
}
