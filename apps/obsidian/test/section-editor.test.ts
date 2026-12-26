// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sectionEditor } from "../src/section-editor.ts";

beforeEach(() => {
  // Not in jsdom: how wide words are.
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
});
afterEach(() => {
  document.body.replaceChildren();
});

/** An editor with the caret at the | in these words. */
function writing(words: string, item?: string) {
  const at = words.indexOf("|");
  const left = vi.fn();
  const changed = vi.fn();
  const view = sectionEditor({
    parent: document.body,
    value: words.replace("|", ""),
    at,
    item,
    look: "list",
    label: "Things",
    attach: async () => ({ ok: true, link: "[[a.jpg]]" }),
    onChange: changed,
    onLeave: left,
  });
  const press = (key: string, more: KeyboardEventInit = {}) =>
    view.contentDOM.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more }),
    );
  const now = () => {
    const { head } = view.state.selection.main;
    const text = view.state.doc.toString();
    return `${text.slice(0, head)}|${text.slice(head)}`;
  };
  return { view, press, now, left, changed };
}

describe("Enter", () => {
  it.each([
    ["- one|", "- ", "- one\n- |"],
    ["- [x] one|", "- [ ] ", "- [x] one\n- [ ] |"],
    ["1. one| two", "1. ", "1. one\n2. | two"],
    ["9) one|", "1. ", "9) one\n10) |"],
    ["- 2026-12-01: Lunch|", "- 2026-12-06: ", "- 2026-12-01: Lunch\n- 2026-12-06: |"],
    ["one|", undefined, "one\n|"],
    ["- one|", undefined, "- one\n- |"],
    ["- one\n- |", undefined, "- one\n|"],
    ["> one|", undefined, "> one\n> |"],
  ])("in %j", (words, item, after) => {
    const { press, now, left } = writing(words, item);
    press("Enter");
    expect(now()).toBe(after);
    expect(left).not.toHaveBeenCalled();
  });

  it("on an empty item is the end of the list", () => {
    const { press, view, left } = writing("- one\n- |", "- ");
    press("Enter");
    expect(view.state.doc.toString()).toBe("- one");
    expect(left).toHaveBeenCalledOnce();
  });
});

it("joins an item with the one before it, without its mark", () => {
  const { press, now } = writing("- one\n- |two", "- ");
  press("Backspace");
  expect(now()).toBe("- one|two");
});

it("puts stars around what is chosen, and takes them off", () => {
  const { view, press } = writing("|one two");
  view.dispatch({ selection: { anchor: 0, head: 3 } });
  press("b", { ctrlKey: true });
  expect(view.state.doc.toString()).toBe("**one** two");
  press("b", { ctrlKey: true });
  expect(view.state.doc.toString()).toBe("one two");
});

it("hides the marks around words but where the caret is, and never changes them", () => {
  const { view, changed } = writing(
    "|a **b** `*c*` [[Bath|there]]\n\n- [ ] d\n```\n**e**\n```".replace("|a", "|a"),
  );
  const line = () => view.contentDOM.querySelector(".cm-line")?.textContent;
  expect(line()).toBe("a b *c* there");
  view.dispatch({ selection: { anchor: 4 } });
  expect(line()).toBe("a **b** *c* there");
  expect(view.contentDOM.textContent).toContain("**e**");
  expect(changed).not.toHaveBeenCalled();
});

it("ticks a box where it stands", () => {
  const { view } = writing("|- [ ] one");
  view.contentDOM
    .querySelector(".kibako-w-box")
    ?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  expect(view.state.doc.toString()).toBe("- [x] one");
});

it("is done with Escape, and says so once", () => {
  const { press, left } = writing("one|");
  press("Escape");
  expect(left).toHaveBeenCalledOnce();
});
