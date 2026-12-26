// Dragging things in a list to another place, with the mouse, a finger (held for a moment, so that a swipe
// still scrolls) or Alt and an arrow key. Works on the elements themselves, so nothing is drawn while one is
// on its way: what can be moved has `data-move`, and what it is taken by has `data-grip`.
import { landing, moved } from "./arrangement.ts";

const HOLD = 350;
/** How far a press may stray and still be a press. */
const STRAY = 5;
const EDGE = 36;

interface Drag {
  el: HTMLElement;
  /** `el` and what it can change places with, in order. */
  all: HTMLElement[];
  boxes: { top: number; height: number }[];
  from: number;
  to: number;
  startY: number;
  y: number;
  scroller: Element | null;
  startScroll: number;
}

const siblings = (el: HTMLElement) =>
  [...(el.parentElement?.children ?? [])].filter(
    (c): c is HTMLElement => (c as HTMLElement).dataset.move !== undefined,
  );

function scrollerOf(el: Element): Element | null {
  for (let at = el.parentElement; at; at = at.parentElement) {
    const flow = el.ownerDocument.defaultView?.getComputedStyle(at).overflowY;
    if ((flow === "auto" || flow === "scroll") && at.scrollHeight > at.clientHeight) return at;
  }
  return null;
}

/** `drop` gets what was moved and the keys of its list in their new order. Returns what undoes all this. */
export function reorderable(root: HTMLElement, drop: (el: HTMLElement, keys: string[]) => void): () => void {
  /** Changes when the pane is moved to a window of its own. */
  let win = root.ownerDocument.defaultView ?? window;
  let pressed: { el: HTMLElement; x: number; y: number; id: number; hold: number | null } | null = null;
  let drag: Drag | null = null;
  let frame = 0;
  /** The press that ends a drag is not a click on the link under it. */
  let dragged = false;

  const start = () => {
    if (!pressed) return;
    const { el, y, id } = pressed;
    pressed = null;
    const all = siblings(el);
    if (all.length < 2) return;
    const scroller = scrollerOf(root);
    drag = {
      el,
      all,
      boxes: all.map((s) => {
        const { top, height } = s.getBoundingClientRect();
        return { top, height };
      }),
      from: all.indexOf(el),
      to: all.indexOf(el),
      startY: y,
      y,
      scroller,
      startScroll: scroller?.scrollTop ?? 0,
    };
    dragged = true;
    root.setPointerCapture?.(id);
    root.dataset.moving = "";
    el.dataset.moved = "";
    frame = win.requestAnimationFrame(follow);
  };

  /** Once per frame, also while the pointer rests at an edge and the list scrolls under it. */
  const follow = () => {
    if (!drag) return;
    const { scroller, y } = drag;
    if (scroller) {
      const { top, bottom } = scroller.getBoundingClientRect();
      if (y < top + EDGE) scroller.scrollTop -= Math.ceil((top + EDGE - y) / 4);
      else if (y > bottom - EDGE) scroller.scrollTop += Math.ceil((y - bottom + EDGE) / 4);
    }
    place(drag);
    frame = win.requestAnimationFrame(follow);
  };

  const place = (drag: Drag) => {
    const { scroller, boxes, from, el, all, y } = drag;
    const last = boxes.length - 1;
    const own = boxes[from] ?? { top: 0, height: 0 };
    const end = boxes[last] ?? own;
    // It stays within its list.
    const by = Math.min(
      Math.max(
        y - drag.startY + (scroller?.scrollTop ?? 0) - drag.startScroll,
        (boxes[0]?.top ?? own.top) - own.top,
      ),
      end.top + end.height - own.top - own.height,
    );
    const to = landing(boxes, from, by);
    drag.to = to;
    const next = boxes[from + 1];
    const before = boxes[from - 1];
    const gap = next ? next.top - own.top - own.height : before ? own.top - before.top - before.height : 0;
    all.forEach((other, i) => {
      if (other === el) return;
      const aside = i > from && i <= to ? -1 : i < from && i >= to ? 1 : 0;
      other.style.transform = aside === 0 ? "" : `translateY(${aside * (own.height + gap)}px)`;
    });
    el.style.transform = `translateY(${by}px)`;
  };

  const end = (keep: boolean) => {
    if (pressed?.hold) win.clearTimeout(pressed.hold);
    pressed = null;
    if (!drag) return;
    // A quick drop comes before the frame that would have followed the last move.
    if (keep) place(drag);
    const { el, all, from, to } = drag;
    drag = null;
    win.cancelAnimationFrame(frame);
    // In their new places before the shifts go, so nothing jumps back in between.
    if (keep && to !== from)
      drop(
        el,
        moved(all, from, to).map((s) => s.dataset.move ?? ""),
      );
    delete root.dataset.moving;
    delete el.dataset.moved;
    for (const s of all) s.style.transform = "";
  };

  const onDown = (event: PointerEvent) => {
    dragged = false;
    end(false);
    if (event.button !== 0 || !event.isPrimary || event.ctrlKey) return;
    const el = (event.target as Element)
      .closest<HTMLElement>("[data-grip]")
      ?.closest<HTMLElement>("[data-move]");
    if (!el) return;
    // A pen scrolls too.
    const held = event.pointerType !== "mouse";
    pressed = {
      el,
      x: event.clientX,
      y: event.clientY,
      id: event.pointerId,
      hold: held ? win.setTimeout(start, HOLD) : null,
    };
  };
  const onMove = (event: PointerEvent) => {
    if (drag) drag.y = event.clientY;
    if (!pressed || Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) < STRAY) return;
    if (pressed.hold !== null) return end(false);
    start();
    if (drag) (drag as Drag).y = event.clientY;
  };
  const onUp = (event: PointerEvent) => {
    if (drag) drag.y = event.clientY;
    end(true);
  };
  const onCancel = () => end(false);
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape" && drag) {
      event.preventDefault();
      event.stopPropagation();
      return end(false);
    }
    dragged &&= drag !== null;
    const step = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    // Not when the person gave these keys to a command.
    if (
      event.defaultPrevented ||
      step === 0 ||
      !event.altKey ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey
    )
      return;
    const focused = event.target as HTMLElement;
    const el = focused.closest?.<HTMLElement>("[data-grip]")?.closest<HTMLElement>("[data-move]");
    if (!el || !root.contains(el)) return;
    event.preventDefault();
    event.stopPropagation();
    const all = siblings(el);
    const from = all.indexOf(el);
    const to = from + step;
    if (to < 0 || to >= all.length) return;
    drop(
      el,
      moved(all, from, to).map((s) => s.dataset.move ?? ""),
    );
    // Moving an element takes the focus from it.
    focused.focus();
    el.scrollIntoView?.({ block: "nearest" });
  };
  const onClick = (event: MouseEvent) => {
    if (!dragged) return;
    dragged = false;
    event.preventDefault();
    event.stopPropagation();
  };
  /** The link's own drag, unless it is for another pane, and while something is moved the scrolling and the menu
   *  of a long press. */
  const instead = (event: Event) => {
    const own = event.type === "dragstart" && !(event.target as Element).closest?.("[data-drag]");
    if (own || drag) event.preventDefault();
    if (drag) event.stopPropagation();
  };

  root.addEventListener("pointerdown", onDown);
  root.addEventListener("click", onClick, true);
  root.addEventListener("dragstart", instead);
  root.addEventListener("contextmenu", instead, true);
  root.addEventListener("touchmove", instead, { passive: false });
  const listen = () => {
    const at = win;
    at.addEventListener("pointermove", onMove);
    at.addEventListener("pointerup", onUp);
    at.addEventListener("pointercancel", onCancel);
    at.addEventListener("blur", onCancel);
    at.addEventListener("keydown", onKey, true);
    return () => {
      at.removeEventListener("pointermove", onMove);
      at.removeEventListener("pointerup", onUp);
      at.removeEventListener("pointercancel", onCancel);
      at.removeEventListener("blur", onCancel);
      at.removeEventListener("keydown", onKey, true);
    };
  };
  let deafen = listen();
  // Obsidian's own: it moves the pane as it is, without closing it.
  const settle = root.onWindowMigrated?.(() => {
    end(false);
    deafen();
    win = root.ownerDocument.defaultView ?? window;
    deafen = listen();
  });
  return () => {
    end(false);
    settle?.();
    deafen();
    root.removeEventListener("pointerdown", onDown);
    root.removeEventListener("click", onClick, true);
    root.removeEventListener("dragstart", instead);
    root.removeEventListener("contextmenu", instead, true);
    root.removeEventListener("touchmove", instead);
  };
}
