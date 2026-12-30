// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { carryFolds, keepFolds, refold } from "../src/folds.ts";

const WORDS = "- ```\n  > [!note]- A\n  ```\n\n> [!note]- A\n> x\n\n> [!note]- A\n> y\n\n> [!tip]+ B";

/** As Obsidian draws them, after a press on one. */
async function toggle(words: string, path: string, index: number) {
  const { words: now, names } = refold(words, path);
  const signs = [...now.matchAll(/^> \[!\w+\]([+-])/gm)].map(([, sign]) => sign);
  expect(names).toHaveLength(signs.length);
  const el = document.createElement("div");
  el.innerHTML = signs
    .map(
      (sign) =>
        `<div class="callout is-collapsible${sign === "-" ? " is-collapsed" : ""}"><div class="callout-title"></div></div>`,
    )
    .join("");
  const stop = keepFolds(el, names);
  const callout = el.children[index] as HTMLElement;
  callout.addEventListener("click", () => setTimeout(() => callout.classList.toggle("is-collapsed")));
  (callout.firstElementChild as HTMLElement).click();
  await vi.waitFor(() => expect(refold(words, path).words).not.toBe(now));
  stop();
}

it("draws a callout the way it was left, and no other", async () => {
  expect(refold(WORDS, "a.md").words).toBe(WORDS);
  await toggle(WORDS, "a.md", 1);
  const open = WORDS.replace("- A\n> y", "+ A\n> y");
  expect(refold(WORDS, "a.md").words).toBe(open);
  expect(refold(WORDS, "b.md").words).toBe(WORDS);
  // By itself, as in another section or without the one above it.
  expect(refold("> [!note]- A\n> y", "a.md").words).toBe("> [!note]+ A\n> y");
  expect(refold("> [!note]- A\n> x", "a.md").words).toBe("> [!note]- A\n> x");
  await toggle(WORDS, "a.md", 2);
  expect(refold(WORDS, "a.md").words).toBe(open.replace("+ B", "- B"));
});

it("keeps one open that is written in", async () => {
  const was = "> [!note]- A\n> one";
  const is = "> [!note]- A\n> one t";
  await toggle(was, "c.md", 0);
  carryFolds("c.md", was, is);
  expect(refold(is, "c.md").words).toBe(is.replace("-", "+"));
  // What it said before, for when this is undone.
  expect(refold(was, "c.md").words).toBe(was.replace("-", "+"));
  const more = `${is}\n> > [!tip]- B\n> > two`;
  carryFolds("c.md", is, more);
  expect(refold(more, "c.md").words).toBe(more.replace("-", "+"));
});

it("counts only the callouts Obsidian draws, whatever spaces end their lines", async () => {
  const words = "> plain\n> [!note]- not one\n\n> [!note]- A  \n> x\n> > [!tip]- B";
  expect(refold(words, "d.md").names).toHaveLength(2);
  await toggle("> [!note]- C  \n> x", "d.md", 0);
  expect(refold("> [!note]- C\n> x", "d.md").words).toBe("> [!note]+ C\n> x");
});
