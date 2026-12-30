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

/** Stands in for Obsidian. */
const draw = (words: string, into: HTMLElement) => {
  into.textContent = words.toUpperCase();
  return { done: Promise.resolve(), remove: () => {} };
};

/** Stands in for the buttons of a block of code: what a press copies. */
const copied = vi.fn();
const bar = (doc: Document, code: () => string) => {
  const el = doc.createElement("button");
  el.onclick = () => copied(code());
  return el;
};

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
    draw,
    bar,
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

it("shows the marks of every heading where the caret is", () => {
  const { view } = writing("|one\n\n## Two\n\n### Three");
  const seen = () => [...view.contentDOM.querySelectorAll(".kibako-w-heading")].map((el) => el.textContent);
  expect(seen()).toEqual(["Two", "Three"]);
  view.dispatch({ selection: { anchor: 9 } });
  expect(seen()).toEqual(["## Two", "Three"]);
  const { view: own } = writing("## O|wn\none");
  expect(own.contentDOM.textContent).toContain("## Own");
  own.dispatch({ selection: { anchor: 8 } });
  expect(own.contentDOM.textContent).not.toContain("#");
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
      draw,
      bar,
      attach: async () => ({ ok: false, message: "" }),
      onChange: vi.fn(),
      onLeave: vi.fn(),
    });
    await Promise.resolve();
    expect(view.contentDOM.textContent).toContain("return");
  });
});

describe("a table", () => {
  const TABLE = "| a | b |\n|---|---|\n| c | d |";
  const drawn = () => [...document.querySelectorAll(".kibako-w-table")].map((el) => el.textContent);

  it("is drawn unless the caret is in it", () => {
    const { view, changed } = writing(`|## T\n\n${TABLE}\n\nafter`);
    expect(drawn()).toEqual([TABLE.toUpperCase()]);
    view.dispatch({ selection: { anchor: 10 } });
    expect(drawn()).toEqual([]);
    expect(view.contentDOM.textContent).toContain("|---|---|");
    view.dispatch({ selection: { anchor: 0 } });
    expect(drawn()).toEqual([TABLE.toUpperCase()]);
    expect(changed).not.toHaveBeenCalled();
  });

  it("stays as it is until the press that leaves it is over", async () => {
    const { view } = writing(`|one\n\n${TABLE}`);
    view.dispatch({ selection: { anchor: 8 } });
    const press = (type: string) => view.contentDOM.dispatchEvent(new MouseEvent(type, { bubbles: true }));
    press("pointerdown");
    view.dispatch({ selection: { anchor: 0 }, userEvent: "select.pointer" });
    expect(drawn()).toEqual([]);
    press("pointerup");
    await vi.waitFor(() => expect(drawn()).toHaveLength(1));
    // The end of this press is never heard of.
    press("pointerdown");
    view.dispatch({ selection: { anchor: 8 } });
    expect(drawn()).toEqual([]);
  });

  it.each([
    ["| a | b |\n|---|---|\n| c \\| d | e |\n|  | f | ", [3, 7, 28, 32, 37, 41]],
    ["a | b\n--- | ---\nc | d\nx | ", [1, 5, 17, 21, 23, 26]],
  ])("is written in where it was pressed: %j", (words, places) => {
    const { view } = writing(`|one\n\n${words}`);
    const cells = (table: Element) => [...table.querySelectorAll("td")];
    places.forEach((place, i) => {
      view.dispatch({ selection: { anchor: 0 } });
      const table = document.querySelector(".kibako-w-table") as HTMLElement;
      table.innerHTML = `<table>${"<tr><td></td><td></td></tr>".repeat(3)}</table>`;
      cells(table)[i]?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      expect(view.state.selection.main.head - 5).toBe(place);
      expect(drawn()).toEqual([]);
    });
  });

  it("is not drawn while its next row is on its way", () => {
    const { view, press } = writing("|one\n\n| a | b |\n|---|---|\n\nafter");
    view.dispatch({ selection: { anchor: 24 } });
    press("Enter");
    expect(view.state.selection.main.head).toBe(25);
    expect(drawn()).toEqual([]);
    view.dispatch({ selection: { anchor: 0 } });
    expect(drawn()).toHaveLength(1);
    // Words on the line below one that is drawn are no row of it.
    view.dispatch({ selection: { anchor: 25 } });
    view.dispatch(view.state.replaceSelection("x"));
    expect(drawn()).toHaveLength(1);
  });

  it.each([
    ["in code", `\`\`\`\n${TABLE}\n\`\`\``],
    ["right under words", `words\n${TABLE}`],
    ["without its line", "| a | b |\n| c | d |"],
    ["in a quote", TABLE.replace(/^/gm, "> ")],
  ])("is left as it is %s", (_, words) => {
    writing(`|one\n\n${words}`);
    expect(drawn()).toEqual([]);
  });

  it("takes a picture that is dropped on it into the cell", async () => {
    const { view } = writing(`|one\n\n${TABLE}`);
    const table = document.querySelector(".kibako-w-table") as HTMLElement;
    table.innerHTML = "<table><tr><th>a</th><th>b</th></tr><tr><td>c</td><td>d</td></tr></table>";
    const files = [new File([""], "a.jpg", { type: "image/jpeg" })];
    const drop = new MouseEvent("drop", { bubbles: true, cancelable: true });
    Object.assign(drop, { dataTransfer: { files, types: ["Files"], getData: () => "" } });
    table.querySelector("td")?.dispatchEvent(drop);
    await vi.waitFor(() => expect(view.state.doc.toString()).toContain("| c![[a.jpg]] | d |"));
    expect(drop.defaultPrevented).toBe(true);
  });

  it("ends where its rows do", () => {
    writing(`|one\n\na | b\n--- | ---\nc | d\nafter\n\n${TABLE}`);
    expect(drawn()).toEqual(["A | B\n--- | ---\nC | D", TABLE.toUpperCase()]);
  });
});

describe("a block of code", () => {
  it("has a box of its own, with buttons that know its words", () => {
    const { view } = writing(
      "|a\n```py\none\n  two\n```\n> ```\n> three\n> ```\n- b\n  ```\n  four\n  ```\nc",
    );
    const boxes = [...view.contentDOM.querySelectorAll(".kibako-w-code-box")];
    expect(boxes.map((el) => el.children.length)).toEqual([4, 3, 3]);
    view.dispatch({ changes: { from: 0, insert: "new\n" } });
    for (const button of view.contentDOM.querySelectorAll("button")) button.click();
    expect(copied.mock.calls.flat()).toEqual(["one\n  two", "three", "four"]);
  });

  it.each([
    ["> ```\n> >>> x = 1\n> ```", ">>> x = 1"],
    ["> > ```\n> > > y\n> > ```", "> y"],
    ["- ```js\n  listed\n    more\n  ```", "listed\n  more"],
    ["12. ```\n    listed\n    ```", "listed"],
  ])("copies only the code of %j", (words, code) => {
    copied.mockClear();
    const { view } = writing(`|a\n\n${words}`);
    view.contentDOM.querySelector("button")?.click();
    expect(copied).toHaveBeenCalledWith(code);
  });

  it("takes in the empty line that is written on at the end", () => {
    const { view } = writing("```\none\n|");
    expect(view.contentDOM.querySelector(".kibako-w-code-box")?.children).toHaveLength(3);
  });

  it.each([
    ["```\nb\n~~~", "~~~"],
    ["```\nb\n```no end", "```no end"],
    ["````\nb\n```", "```"],
    ["```\nb\n```", ""],
  ])("shows its last line unless that ends it: %j", (words, last) => {
    const { view } = writing(`|a\n\n${words}`);
    expect([...view.contentDOM.querySelectorAll(".cm-line")].at(-1)?.textContent).toBe(last);
  });

  it("is not in one box with the rows of a table", () => {
    const { view } = writing("|| a |\n| b |\n```\nc\n```");
    expect([...view.contentDOM.querySelectorAll(".kibako-w-scroll")].map((el) => el.children.length)).toEqual(
      [2, 3],
    );
  });
});

describe("a callout", () => {
  const CALLOUT = "> [!note]- Title\n> one\n> two";
  const drawn = () => [...document.querySelectorAll(".kibako-w-callout")].map((el) => el.textContent);

  it("is drawn unless the caret is in it", () => {
    const { view, changed } = writing(`|a\n\n${CALLOUT}\n\nb`);
    expect(drawn()).toEqual([CALLOUT.toUpperCase()]);
    view.dispatch({ selection: { anchor: 5 } });
    expect(drawn()).toEqual([]);
    expect(view.contentDOM.textContent).toContain("[!note]- Title");
    expect(changed).not.toHaveBeenCalled();
  });

  it.each([
    ["one right under words", `a\n${CALLOUT}`, [CALLOUT]],
    ["the words that go on in it", `${CALLOUT}\nthree\n- b`, [`${CALLOUT}\nthree`]],
    ["two of them", `${CALLOUT}\n\n> [!tip]\n> x`, [CALLOUT, "> [!tip]\n> x"]],
    ["none in code", `\`\`\`\n${CALLOUT}\n\`\`\``, []],
    ["no other quote", "> one\n> [!note] two", []],
  ])("takes %s", (_, words, wanted) => {
    writing(`|x\n\n${words}`);
    expect(drawn()).toEqual(wanted.map((w) => w.toUpperCase()));
  });

  it("has no second box for the code in it", () => {
    const { view } = writing("|a\n\n> [!note]\n> ```py\n> x\n> ```\n\n```\ny\n```");
    expect(view.contentDOM.querySelectorAll(".kibako-w-code-box")).toHaveLength(1);
    expect(view.contentDOM.querySelectorAll("button")).toHaveLength(1);
  });

  it("leaves its title to Obsidian when that opens and closes it", () => {
    const { view } = writing(`|a\n\n${CALLOUT}`);
    const el = document.querySelector(".kibako-w-callout") as HTMLElement;
    el.innerHTML = '<div class="callout is-collapsible"><div class="callout-title">T</div><p>one</p></div>';
    const press = (at: string) => {
      const click = new MouseEvent("click", { bubbles: true, cancelable: true });
      el.querySelector(at)?.dispatchEvent(click);
      return click.defaultPrevented;
    };
    expect(press(".callout-title")).toBe(false);
    expect(drawn()).toHaveLength(1);
    const title = el.querySelector(".callout-title") as HTMLElement;
    title.innerHTML = "<a>T</a>";
    expect(press("a")).toBe(true);
    expect(drawn()).toEqual([]);
    expect(view.state.selection.main.head).toBeGreaterThan(2);
  });
});

describe("marks of a whole line", () => {
  const seen = (view: { contentDOM: HTMLElement }) =>
    [...view.contentDOM.querySelectorAll(".cm-line")].map((el) => el.textContent);

  it("shows the ``` only while the caret is in the block", () => {
    const { view } = writing("|a\n```py\none\n```\n~~~\ntwo\n~~~\nb");
    expect(seen(view)).toEqual(["a", "", "one", "", "", "two", "", "b"]);
    view.dispatch({ selection: { anchor: 9 } });
    expect(seen(view)).toEqual(["a", "```py", "one", "```", "", "two", "", "b"]);
  });

  it("keeps the mark of a list that code starts beside", () => {
    const { view } = writing("|a\n- ```\n  one\n  ```");
    expect(seen(view)).toEqual(["a", "- ```", "  one", ""]);
  });

  it.each(["- b\n---", "```\nx\n```\n---", "b\n- - -", "> b\n---"])(
    "draws a line at the end of %j",
    (words) => {
      const { view } = writing(`|a\n\n${words}\nc`);
      expect(view.contentDOM.querySelectorAll(".kibako-w-ruled")).toHaveLength(1);
    },
  );

  it("draws a line for ---, and dashes under words as they are", () => {
    const { view } = writing("|a\n\n---\n\n***\nb\n---");
    expect(seen(view)).toEqual(["a", "", "", "", "", "b", "---"]);
    expect(view.contentDOM.querySelectorAll(".kibako-w-ruled")).toHaveLength(2);
    view.dispatch({ selection: { anchor: 4 } });
    expect(seen(view)[2]).toBe("---");
  });
});

describe("the heading over a list", () => {
  it("starts the first item with Enter, and none of itself", () => {
    const list = writing("## Things|\n- a", "- ");
    list.press("Enter");
    expect(list.now()).toBe("## Things\n- |\n- a");
    const before = writing("|## Things\n- a", "- ");
    before.press("Enter");
    expect(before.now()).toBe("\n|## Things\n- a");
  });

  it("does not take in the first item", () => {
    const { press, now } = writing("## Things\n- |a", "- ");
    press("Backspace");
    expect(now()).toMatch(/^## Things\n/);
  });
});
