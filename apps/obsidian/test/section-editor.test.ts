// @vitest-environment jsdom
import Prism from "prismjs";
import "prismjs/components/prism-python.js";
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
    prism: async () => Prism,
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

describe("in code", () => {
  const code = (words: string) => `\`\`\`python\n${words}\n\`\`\``;
  it.each([
    ["Tab", "a|", "a   |"],
    ["Tab", "|a", "    |a"],
    ["Tab", "if a:\n  b\n|c", "if a:\n  b\n  |c"],
    ["Tab", "if a:\n\tb\n|c", "if a:\n\tb\n\t|c"],
    ["Shift-Tab", "    a|", "a|"],
    ["Shift-Tab", "\ta|", "a|"],
    ["Shift-Tab", "a|", "a|"],
    ["Enter", "    - a|", "    - a\n    |"],
    ["Shift-Enter", "\ta|b", "\ta\n\t|b"],
    ["Enter", "- |", "- \n|"],
    ["Backspace", "        |a", "    |a"],
    ["Backspace", "- |a", "-|a"],
  ])("%s on %j", (key, words, after) => {
    // In a list too, where these keys do something else.
    for (const item of [undefined, "- "]) {
      const { press, now, left, view } = writing(code(words), item);
      press(key.replace("Shift-", ""), { shiftKey: key.startsWith("Shift") });
      expect(now()).toBe(code(after));
      expect(left).not.toHaveBeenCalled();
      view.destroy();
    }
  });

  it("moves every chosen line, and back", () => {
    const words = code("a\n\n  b\nc");
    const { press, view } = writing(`|${words}`);
    view.dispatch({ selection: { anchor: 0, head: words.indexOf("c", 12) } });
    press("Tab");
    expect(view.state.doc.toString()).toBe(code("  a\n\n    b\nc"));
    press("Tab", { shiftKey: true });
    expect(view.state.doc.toString()).toBe(words);
  });

  it("starts on the line after its fence, and is over after the last", () => {
    const { press, now } = writing("- a\n```|\nb\n```", "- ");
    press("Enter");
    expect(now()).toBe("- a\n```\n|\nb\n```");
    const after = writing("```\nb\n```|", "- ");
    after.press("Enter");
    expect(after.now()).toBe("```\nb\n```\n- |");
  });

  it("is where Tab means something: elsewhere it goes on to what comes next", () => {
    const { view, now } = writing("one|\n```\nb\n```");
    const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    view.contentDOM.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(false);
    expect(now()).toBe("one|\n```\nb\n```");
  });
});

describe("the colours of code", () => {
  /** The words that have a colour, with it, once Prism is there. */
  const coloured = async (words: string) => {
    const made = writing(words);
    await Promise.resolve();
    const now = () =>
      [...made.view.contentDOM.querySelectorAll<HTMLElement>(".token")].map(
        (el) => `${el.className.replace("token ", "")}: ${el.textContent}`,
      );
    return { ...made, colours: now };
  };

  it("are those Prism gives the same words on the page", async () => {
    const source = 'def f(a):\n    """one\n    two"""\n    return f"{a} & <b>" # done';
    const { view, colours } = await coloured(`|\`\`\`python\n${source}\n\`\`\``);
    const page = document.createElement("code");
    page.innerHTML = Prism.highlight(source, Prism.languages.python as Prism.Grammar, "python");
    const letters = (root: Element) => {
      const out: string[] = [];
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const style = walk.currentNode.parentElement?.closest(".token")?.className ?? "";
        for (const letter of walk.currentNode.nodeValue ?? "")
          if (letter !== "\n") out.push(`${letter} ${style}`);
      }
      return out;
    };
    const lines = document.createElement("div");
    lines.append(
      ...[...view.contentDOM.querySelectorAll(".cm-line")].slice(1, -1).map((l) => l.cloneNode(true)),
    );
    expect(letters(lines)).toEqual(letters(page));
    expect(colours()).toContain("keyword: def");
  });

  it("follow what is typed, and end with the block", async () => {
    const { view, colours } = await coloured("|return\n\n```python\nreturn\n```\nreturn");
    expect(colours()).toEqual(["keyword: return"]);
    const at = view.state.doc.line(4).from;
    view.dispatch({ changes: { from: at, insert: "x" } });
    expect(colours()).toEqual([]);
    view.dispatch({ changes: { from: at, to: at + 1, insert: "if " } });
    expect(colours()).toEqual(["keyword: if", "keyword: return"]);
  });

  it("come when the first block of code is written", async () => {
    const { view, colours } = await coloured("one|");
    view.dispatch({ changes: { from: 3, insert: "\n```Python\nreturn\n```" } });
    await Promise.resolve();
    expect(colours()).toEqual(["keyword: return"]);
  });

  it.each([
    ["a quote", "|> ```python\n> return\n> ```", ["keyword: return"]],
    ["a list", "|- a\n  ```python\n  return\n  ```", ["keyword: return"]],
    ["no language", "|```\nreturn\n```", []],
    ["a language nobody knows", "|```constructor\nreturn\n```", []],
    ["what is not a language", "|```extend\nreturn\n```", []],
  ])("in %s", async (_, words, expected) => {
    expect((await coloured(words)).colours()).toEqual(expected);
  });

  it("are left out when Prism does not come", async () => {
    const view = sectionEditor({
      ...{ parent: document.body, value: "```python\nreturn\n```", at: 0, look: "markdown", label: "Things" },
      prism: () => Promise.reject(new Error("no")),
      attach: async () => ({ ok: false, message: "" }),
      onChange: vi.fn(),
      onLeave: vi.fn(),
    });
    await Promise.resolve();
    expect(view.contentDOM.textContent).toContain("return");
  });
});
