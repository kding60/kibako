// @vitest-environment jsdom
// The pins at the top of the sidebar, over a few files in memory.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { type Arrangement, noteOf, pinToggled, toggled, UNARRANGED } from "../src/arrangement.ts";
import type { Host } from "../src/ui.tsx";

const { TFile } = await import("obsidian");
const { Sidebar } = await import("../src/sidebar-view.tsx");

afterEach(cleanup);

const dish = { id: "dish", name: "Dishes", noun: "dish", icon: "soup", folder: "dishes", category: null };
const files = ["dishes/Pie.md", "Borrow.md", "Lend.md"].map((path) =>
  Object.assign(new TFile(), { path, basename: path.replace(/^.*\/|\.md$/g, "") }),
);
const [pie, ...others] = files;

function open(first: Arrangement, current: string | null = null) {
  let sidebar = first;
  const host = () =>
    ({
      app: { vault: { getFileByPath: (path: string) => files.find((f) => f.path === path) ?? null } },
      store: {
        suggestions: [],
        types: new Map([["dish", dish]]),
        typeAt: (path: string) => (path === pie?.path ? dish : null),
        listing: () => ({
          alone: [{ type: dish, files: [pie], archived: [], notes: [] }],
          categories: [],
          inbox: [],
          others,
        }),
        inboxFolder: () => null,
        days: () => [],
      },
      current,
      sidebar,
      arrangeSidebar: (next: Arrangement) => {
        sidebar = next;
      },
    }) as unknown as Host;
  const page = render(<Sidebar host={host()} />);
  return { sidebar: () => sidebar, again: () => page.rerender(<Sidebar host={host()} />) };
}
const names = (list: string) =>
  within(screen.getByRole("region", { name: list }))
    .getAllByRole("listitem")
    .map((li) => li.querySelector("a")?.textContent);

it("has no list of pins until something is pinned", () => {
  open(UNARRANGED);
  expect(screen.queryByRole("region", { name: "Pinned" })).toBeNull();
  // A pin whose file is gone is nothing to show either.
  cleanup();
  open(pinToggled(UNARRANGED, "dishes/Gone.md"));
  expect(screen.queryByRole("region", { name: "Pinned" })).toBeNull();
});

it("lists pins first, each once, and marks the one that is open", () => {
  open(["dishes/Pie.md", "Borrow.md"].reduce(pinToggled, UNARRANGED), noteOf("Borrow.md"));
  expect(screen.getAllByRole("region")[0]?.getAttribute("aria-label")).toBe("Pinned");
  expect(names("Pinned")).toEqual(["Pie", "Borrow"]);
  expect(names("Other notes")).toEqual(["Lend"]);
  expect(document.querySelector("[aria-current=page]")?.textContent).toBe("Borrow");
  // One of a type opens as its page, any other the way Obsidian opens it.
  const hrefs = [...document.querySelectorAll("[data-move=pinned] li a")].map((a) => a.getAttribute("href"));
  expect(hrefs).toEqual(["kibako-note:dishes%2FPie.md", "kibako-file:Borrow.md"]);
});

it("does not take an open pin for one of the other notes when those are closed", () => {
  open(toggled(pinToggled(UNARRANGED, "Borrow.md"), "other"), noteOf("Borrow.md"));
  expect(screen.getByRole("link", { name: /Other notes/ }).className).not.toContain("font-semibold");
});

it("unpins, and leaves the keyboard on the next pin", async () => {
  const { sidebar, again } = open(["dishes/Pie.md", "Borrow.md"].reduce(pinToggled, UNARRANGED));
  const unpin = async (name: string) => {
    const button = screen.getByRole("button", { name });
    button.focus();
    await act(async () => void fireEvent.click(button));
    again();
  };
  await unpin("Unpin Pie");
  expect(sidebar().items.pinned).toEqual(["note:Borrow.md"]);
  expect(document.activeElement?.textContent).toBe("Borrow");
  await unpin("Unpin Borrow");
  expect(screen.queryByRole("region", { name: "Pinned" })).toBeNull();
  expect(document.activeElement).not.toBe(document.body);
});

it("says it is on Home at the name of the box, which leads there", () => {
  open(UNARRANGED, "home");
  const home = screen.getByRole("link", { name: "Kibako home" });
  expect([home.getAttribute("href"), home.getAttribute("aria-current")]).toEqual(["/", "page"]);
});
