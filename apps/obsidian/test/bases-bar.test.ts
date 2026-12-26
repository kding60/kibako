import type { App, BasesViewConfig, QueryController, TFile } from "obsidian";
import { expect, it, vi } from "vitest";
import { barOf } from "../src/bases-bar.ts";

const fileAt = (path: string) => ({ path }) as TFile;
const [pie, soup, old] = [fileAt("Pie.md"), fileAt("Soup.md"), fileAt("old/Stew.md")];
const app = { metadataCache: { isUserIgnored: (path: string) => path.startsWith("old/") } } as unknown as App;

function bar({ parts = {}, limit = 99, files = [pie, soup] }) {
  const inside = {
    results: new Map([pie, soup].map((file) => [file, {}])),
    searchMenu: { toggle: vi.fn() },
    getQueryViewNames: () => ["Cards", "Table", "Quick ones"],
    selectView: vi.fn(),
    view: { focus: vi.fn() },
    ...parts,
  };
  const config = { name: "Cards", getShownCount: (of: number) => Math.min(of, limit) };
  const showBar = vi.fn();
  const made = barOf(
    app,
    inside as unknown as QueryController,
    config as unknown as BasesViewConfig,
    files,
    showBar,
  );
  return { made, inside, showBar };
}

it("has the search, the base's other views and the bar itself", () => {
  const { made, inside, showBar } = bar({});
  made?.search();
  expect(inside.searchMenu.toggle).toHaveBeenCalledOnce();
  expect(made?.others.map((o) => o.name)).toEqual(["Table", "Quick ones", "Filter bar"]);
  made?.others[0]?.open();
  expect(inside.selectView).toHaveBeenCalledWith("Table");
  expect(inside.view.focus).toHaveBeenCalledOnce();
  made?.others[2]?.open();
  expect(showBar).toHaveBeenCalledOnce();
});

it("is none while a filter or a limit leaves a note out, but not for an excluded file", () => {
  expect(bar({ parts: { results: new Map([[pie, {}]]) } }).made).toBeNull();
  expect(bar({ limit: 1 }).made).toBeNull();
  expect(bar({ files: [pie, soup, old] }).made).not.toBeNull();
});

it("is none when an Obsidian has other parts, so that its own bar stays", () => {
  for (const part of ["results", "searchMenu", "getQueryViewNames", "selectView"])
    expect(bar({ parts: { [part]: undefined } }).made).toBeNull();
});
