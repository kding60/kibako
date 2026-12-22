"use client";

import type { CollectionSpec, Renderer, TableSpec, ViewConfig, ViewElement } from "@core/domain";
import { ArrowDownIcon, ArrowUpIcon, SlidersHorizontalIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { availableLayouts } from "@/components/views/registry";
import { resetViewOverrideAction, saveViewOverrideAction } from "@/lib/actions/views";
import { jsonEqual } from "@/lib/view-utils/objects";
import { isConnectionsField } from "@/lib/view-utils/topics";
import { useDemo } from "./demo";

type Column = TableSpec["columns"][number];
const RENDERERS: Renderer[] = [
  "text",
  "number",
  "badge",
  "currency",
  "duration",
  "rating",
  "date",
  "markdown",
  "link",
];
/** Renderer names in the reader's words (the config values stay as they are). */
const RENDERER_LABEL: Record<Renderer, string> = {
  text: "Text",
  number: "Number",
  badge: "Labels",
  currency: "Money",
  duration: "Duration",
  rating: "Stars",
  date: "Date",
  markdown: "Formatted text",
  link: "Link",
};
const LAYOUT_LABEL: Record<CollectionSpec["default_layout"], string> = {
  cards: "Cards",
  topics: "Topics",
  table: "Table",
  board: "Board",
  timeline: "Timeline",
};

function columnLabel(c: Column): string {
  return c.label ?? (c.field.split(".").at(-1) ?? c.field).replaceAll("_", " ");
}

function elementLabel(el: ViewElement): string {
  switch (el.type) {
    case "badge_list":
      return `${el.field.slice(5).replaceAll("_", " ")}`;
    case "metric_row":
      return el.metrics.map((m) => m.label).join(", ");
    case "field":
      return el.display.label ?? el.display.field.slice(5).replaceAll("_", " ");
    case "button":
      return `Button: ${el.label ?? el.icon ?? ""}`;
    case "facts":
      return el.items.map((i) => i.label).join(", ");
    case "signal":
      return "The “why now” line (birthdays, follow-ups, favourites)";
    case "avatar":
      return "Avatar";
    case "connections":
      return "Connected records";
    case "excerpt":
      return `Excerpt: ${el.field.slice(5).replaceAll("_", " ")}`;
    default:
      return "Element";
  }
}

// Key-order-insensitive: `view` is Zod-parsed (schema key order) while `baseView` is the pack literal.
const same = jsonEqual;

/** Initial column list: current columns (visible, in order) then default columns not shown (hidden). */
export function initialColumns(current: TableSpec | undefined, base: TableSpec | undefined) {
  const shown = (current?.columns ?? []).map((c) => ({ column: c, visible: true }));
  const hidden = (base?.columns ?? [])
    .filter((c) => !shown.some((s) => s.column.field === c.field))
    .map((c) => ({ column: c, visible: false }));
  return [...shown, ...hidden];
}

/**
 * Build the override the drawer saves (arrays replace on merge, spec 01). Only sections that differ
 * from the pack default are included, so an untouched section keeps following the default when
 * the pack's view improves. `null` = nothing differs (the caller resets instead of saving).
 */
export function buildOverride(
  input: {
    defaultLayout: CollectionSpec["default_layout"];
    columns: { column: Column; visible: boolean }[] | null;
    body: { element: ViewElement; visible: boolean }[] | null;
  },
  base: ViewConfig,
): Record<string, unknown> | null {
  const collection: Record<string, unknown> = {};
  if (input.defaultLayout !== base.collection.default_layout) {
    collection.default_layout = input.defaultLayout;
  }
  if (input.columns) {
    const columns = input.columns.filter((c) => c.visible).map((c) => c.column);
    if (!same(columns, base.collection.table?.columns)) collection.table = { columns };
  }
  if (input.body) {
    const body = input.body.filter((b) => b.visible).map((b) => b.element);
    if (!same(body, base.collection.cards?.body)) collection.cards = { body };
  }
  return Object.keys(collection).length > 0 ? { collection } : null;
}

export function CustomizeViewDrawer({
  packType,
  view,
  baseView,
  hasOverride,
}: {
  packType: string;
  view: ViewConfig;
  /** The pack default (source of columns/elements that can be re-enabled). */
  baseView: ViewConfig;
  hasOverride: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const demo = useDemo();
  const layouts = availableLayouts(view.collection);
  const [defaultLayout, setDefaultLayout] = useState(view.collection.default_layout);
  const [columns, setColumns] = useState(() =>
    view.collection.table ? initialColumns(view.collection.table, baseView.collection.table) : null,
  );
  const baseBody = baseView.collection.cards?.body ?? view.collection.cards?.body ?? [];
  const [body, setBody] = useState(() =>
    view.collection.cards
      ? baseBody.map((element) => ({
          element,
          visible: view.collection.cards?.body.some((e) => same(e, element)) ?? true,
        }))
      : null,
  );

  const move = (i: number, d: -1 | 1) =>
    setColumns((cols) => {
      if (!cols) return cols;
      const j = i + d;
      if (j < 0 || j >= cols.length) return cols;
      const next = [...cols];
      [next[i], next[j]] = [next[j] as (typeof next)[number], next[i] as (typeof next)[number]];
      return next;
    });

  const visibleCount = columns?.filter((c) => c.visible).length ?? 0;

  const save = () =>
    startTransition(async () => {
      setError(null);
      const override = buildOverride({ defaultLayout, columns, body }, baseView);
      const res = override
        ? await saveViewOverrideAction({ packType, override })
        : await resetViewOverrideAction({ packType });
      if (!res.ok) {
        if (demo.refused(res.error)) return;
        setError(res.error.fieldErrors?.map((e) => e.message).join(" ") || res.error.message);
        return;
      }
      toast.success("View saved.");
      setOpen(false);
      router.refresh();
    });

  const reset = () =>
    startTransition(async () => {
      const res = await resetViewOverrideAction({ packType });
      if (!res.ok) {
        if (demo.refused(res.error)) return;
        setError(res.error.message);
        return;
      }
      toast.success("View reset to the pack default.");
      setOpen(false);
      router.refresh();
    });

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger render={<Button variant="outline" size="sm" />}>
        <SlidersHorizontalIcon aria-hidden /> Customize view
      </SheetTrigger>
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Customize view</SheetTitle>
          <SheetDescription>
            This changes only what you see here. Your assistant keeps saving the same data.
          </SheetDescription>
        </SheetHeader>
        <div className="flex flex-1 flex-col gap-8 px-6 pt-6">
          <section className="flex flex-col gap-2">
            <label htmlFor="cv-layout" className="font-semibold text-sm">
              Open this pack as
            </label>
            <select
              id="cv-layout"
              value={defaultLayout}
              onChange={(e) => setDefaultLayout(e.target.value as CollectionSpec["default_layout"])}
              className="field max-w-48"
            >
              {layouts.map((l) => (
                <option key={l} value={l}>
                  {LAYOUT_LABEL[l]}
                </option>
              ))}
            </select>
          </section>

          {columns ? (
            <section className="flex flex-col gap-2">
              <h3 className="font-semibold text-sm">Table columns</h3>
              <ul className="flex flex-col divide-y divide-rule border-rule border-y">
                {columns.map((c, i) => (
                  <li key={c.column.field} className="flex items-center gap-2.5 py-0.5 text-sm">
                    <label className="flex min-h-9 min-w-0 flex-1 items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={c.visible}
                        disabled={c.visible && visibleCount === 1}
                        onChange={() =>
                          setColumns(
                            (cols) =>
                              cols?.map((x, j) => (j === i ? { ...x, visible: !x.visible } : x)) ?? null,
                          )
                        }
                        className="size-4 accent-primary"
                      />
                      <span className="min-w-0 flex-1 truncate first-letter:uppercase">
                        <span className="sr-only">Show </span>
                        {columnLabel(c.column)}
                      </span>
                    </label>
                    {isConnectionsField(c.column.field) ? null : (
                      <select
                        aria-label={`Show ${columnLabel(c.column)} as`}
                        value={c.column.renderer ?? ""}
                        onChange={(e) =>
                          setColumns(
                            (cols) =>
                              cols?.map((x, j) =>
                                j === i
                                  ? {
                                      ...x,
                                      column: {
                                        ...x.column,
                                        renderer: (e.target.value || undefined) as Renderer | undefined,
                                      },
                                    }
                                  : x,
                              ) ?? null,
                          )
                        }
                        className="field w-32 shrink-0 sm:min-h-8 sm:w-36 sm:py-0.5"
                      >
                        <option value="">Automatic</option>
                        {RENDERERS.map((r) => (
                          <option key={r} value={r}>
                            {RENDERER_LABEL[r]}
                          </option>
                        ))}
                      </select>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      onClick={() => move(i, -1)}
                      disabled={i === 0}
                      aria-label={`Move ${columnLabel(c.column)} up`}
                    >
                      <ArrowUpIcon aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      onClick={() => move(i, 1)}
                      disabled={i === columns.length - 1}
                      aria-label={`Move ${columnLabel(c.column)} down`}
                    >
                      <ArrowDownIcon aria-hidden />
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {body && body.length > 0 ? (
            <section className="flex flex-col gap-2">
              <h3 className="font-semibold text-sm">On each card</h3>
              <ul className="flex flex-col">
                {body.map((b, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: positional config
                  <li key={i}>
                    <label className="flex min-h-9 items-center gap-2.5 text-sm">
                      <input
                        type="checkbox"
                        checked={b.visible}
                        onChange={() =>
                          setBody(
                            (list) =>
                              list?.map((x, j) => (j === i ? { ...x, visible: !x.visible } : x)) ?? null,
                          )
                        }
                        className="size-4 accent-primary"
                      />
                      <span className="first-letter:uppercase">{elementLabel(b.element)}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {error ? (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          ) : null}
          <div className="sticky bottom-0 mt-auto flex flex-wrap gap-2 border-rule border-t bg-popover py-4">
            <Button onClick={demo.guard(save)} busy={pending}>
              {pending ? "Saving…" : "Save view"}
            </Button>
            <Button variant="ghost" onClick={demo.guard(reset)} busy={pending} disabled={!hasOverride}>
              Reset to pack default
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
