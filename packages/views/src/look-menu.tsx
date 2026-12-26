import {
  type CollectionSpec,
  dressed,
  inLayout,
  isPictured,
  isPlain,
  isPresent,
  type Layout,
  type Look,
  layoutOf,
  layoutsOf,
  type Part,
  PLAIN_LOOK,
  SUBTITLE,
  shownParts,
} from "@core/vault/view";
import { cn } from "cn";
import { SlidersHorizontalIcon } from "lucide-react";
import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { buttonClass } from "./chrome/button.ts";
import { CheckBox } from "./chrome/check-box.tsx";
import { Segmented } from "./chrome/segmented.tsx";
import type { ViewRecord } from "./types.ts";
import { factValue, hasPicture, subtitleText } from "./utils/card.ts";

const LAYOUTS: Record<Layout, string> = { cards: "Cards", list: "List", table: "Table" };

/** The parts that some of these notes show now, or would: a tick that changes nothing is not offered. */
function offered(config: CollectionSpec, look: Look, records: readonly ViewRecord[]): Part[] {
  const layout = layoutOf(config, look);
  // Without pictures, what a cover said stands under the name.
  const whole = dressed(config, { ...look, hidden: [] });
  const { cover, header } = whole.cards;
  const tall = layout === "cards" && cover?.tall && records.some((r) => hasPicture(cover, r.data));
  // A row has the line under the name or, where a note has none, its facts.
  const named =
    layout === "list" &&
    !look.hidden.includes(SUBTITLE) &&
    records.every((r) => subtitleText(r.data, header.subtitle) !== undefined);
  return shownParts(whole, layout).filter((part) => {
    if (part.of === "column") return true;
    if ((part.of === "fact" && named) || (part.of === "excerpt" && tall)) return false;
    const fields = part.of === "subtitle" ? [part.field].flat() : [part.field];
    return records.some((r) => fields.some((f) => isPresent(factValue(r.data, f))));
  });
}

/** "Display": how the person wants to see this collection. It stays open, so that each change is seen as it is made. */
export function LookMenu({
  config,
  look,
  records,
  onChange,
  others = [],
}: {
  /** The collection as its type says it, without the person's changes. */
  config: CollectionSpec;
  look: Look;
  /** The notes it is about. */
  records: readonly ViewRecord[];
  onChange: (look: Look) => void;
  /** What the app around this page has for these notes. */
  others?: readonly { name: string; open: () => void }[];
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const box = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const doc = box.current?.ownerDocument;
    if (!open || !doc) return;
    const away = (event: Event) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    doc.addEventListener("pointerdown", away, true);
    return () => doc.removeEventListener("pointerdown", away, true);
  }, [open]);
  useLayoutEffect(() => {
    const el = panel.current;
    if (!open || !el) return;
    // It hangs from the button's right side; in a narrow pane there may not be room to the left of that.
    const pane = el.closest(".kibako")?.getBoundingClientRect().left ?? 0;
    const over = pane + 8 - el.getBoundingClientRect().left;
    if (over > 0) el.style.translate = `${over}px`;
    el.focus({ preventScroll: true });
  }, [open]);

  const layout = layoutOf(config, look);
  const parts = open ? offered(config, look, records) : [];
  const { size, compact, pictures, ...rest } = look;
  const show = (part: string, on: boolean) =>
    onChange({ ...look, hidden: on ? look.hidden.filter((p) => p !== part) : [...look.hidden, part] });
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape and leaving it close what is inside
    <span
      ref={box}
      className="relative"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        event.stopPropagation();
        setOpen(false);
        button.current?.focus();
      }}
      onBlur={({ relatedTarget }) => {
        if (relatedTarget && !box.current?.contains(relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(!open)}
        className={cn(buttonClass.quiet, "relative max-sm:px-2.5")}
      >
        <SlidersHorizontalIcon aria-hidden />
        <span className="max-sm:sr-only">Display</span>
        {/* Its name under the pointer, where there is only the icon. */}
        <span title="Display" className="absolute inset-0 sm:hidden" />
      </button>
      {open ? (
        <div
          ref={panel}
          role="dialog"
          aria-label="Display"
          tabIndex={-1}
          className="absolute top-full right-0 z-30 mt-1.5 flex w-72 flex-col gap-4 rounded-lg border border-border bg-card p-4 text-card-foreground text-sm shadow-(--shadow-card-hover) outline-none"
        >
          <Choice name="Layout" id={`${id}-layout`}>
            <Segmented
              aria-labelledby={`${id}-layout`}
              options={layoutsOf(config).map((value) => ({ value, name: LAYOUTS[value] }))}
              value={layout}
              onChange={(value) => onChange(inLayout(config, look, value))}
            />
          </Choice>
          {layout === "cards" ? (
            <Choice name="Card size" id={`${id}-size`}>
              <Segmented
                aria-labelledby={`${id}-size`}
                options={[
                  { value: "small", name: "Small" },
                  { value: "medium", name: "Medium" },
                  // One card fills a phone already.
                  { value: "large", name: "Large", className: size === "large" ? "" : "max-sm:hidden" },
                ]}
                value={size ?? "medium"}
                onChange={(value) =>
                  onChange({
                    ...rest,
                    ...(compact ? { compact } : {}),
                    ...(pictures === false ? { pictures } : {}),
                    ...(value === "medium" ? {} : { size: value }),
                  })
                }
              />
            </Choice>
          ) : (
            <Choice name="Rows" id={`${id}-rows`}>
              <Segmented
                aria-labelledby={`${id}-rows`}
                options={[
                  { value: "roomy", name: "Roomy" },
                  { value: "compact", name: "Compact" },
                ]}
                value={compact ? "compact" : "roomy"}
                onChange={(value) =>
                  onChange({
                    ...rest,
                    ...(size ? { size } : {}),
                    ...(pictures === false ? { pictures } : {}),
                    ...(value === "compact" ? { compact: true } : {}),
                  })
                }
              />
            </Choice>
          )}
          {parts.length > 0 || isPictured(config) ? (
            <fieldset className="min-w-0">
              <legend className="mb-1 text-muted-foreground text-xs">Show</legend>
              {isPictured(config) && layout !== "table" ? (
                <Tick
                  name="Pictures"
                  checked={pictures !== false}
                  onChange={(on) => {
                    const { pictures: _, ...others } = look;
                    onChange(on ? others : { ...others, pictures: false });
                  }}
                />
              ) : null}
              {parts.map((part) => (
                <Tick
                  key={part.id}
                  name={part.name}
                  checked={!look.hidden.includes(part.id)}
                  onChange={(on) => show(part.id, on)}
                />
              ))}
            </fieldset>
          ) : null}
          {others.length > 0 ? (
            <Choice name="Obsidian’s own" id={`${id}-others`}>
              <ul aria-labelledby={`${id}-others`} className="flex flex-wrap gap-x-4">
                {others.map(({ name, open }) => (
                  <li key={name}>
                    <button
                      type="button"
                      className="link rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:py-3"
                      onClick={() => {
                        setOpen(false);
                        button.current?.focus();
                        open();
                      }}
                    >
                      {name}
                    </button>
                  </li>
                ))}
              </ul>
            </Choice>
          ) : null}
          {isPlain(look) ? null : (
            <button
              type="button"
              className="link self-start rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:py-3"
              onClick={() => {
                onChange(PLAIN_LOOK);
                // This button is about to go.
                panel.current?.focus();
              }}
            >
              Back to how it was
            </button>
          )}
        </div>
      ) : null}
    </span>
  );
}

function Choice({ name, id, children }: { name: string; id: string; children: ReactNode }) {
  return (
    <div>
      <p id={id} className="mb-1.5 text-muted-foreground text-xs">
        {name}
      </p>
      {children}
    </div>
  );
}

function Tick({
  name,
  checked,
  onChange,
}: {
  name: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="-mx-1.5 flex cursor-pointer items-center gap-2.5 rounded-md px-1.5 py-2.5 hover:bg-foreground/5 sm:py-1">
      <input
        type="checkbox"
        className="peer sr-only"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <CheckBox checked={checked} />
      <span className="min-w-0 truncate">{name}</span>
    </label>
  );
}
