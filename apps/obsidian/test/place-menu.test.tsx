// @vitest-environment jsdom
// Right-clicking a place of notes, wherever a link leads to it.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Host } from "../src/ui.tsx";

const { categoryHref, collectionHref, folderHref, JOURNAL_HREF, OTHER_HREF, Root } = await import(
  "../src/ui.tsx"
);

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

const of = (id: string, noun: string, folder: string, category: string | null) => ({
  id,
  name: id,
  noun,
  folder,
  category,
});
const idea = of("idea", "idea", "ideas", "Life");
const person = of("person", "person", "people", "Life");
const types = [idea, person];

/** What the menu of this link offers, and what was started by choosing all of it. */
async function menuAt(href: string, hidden = "") {
  const started: string[] = [];
  const host = {
    app: { vault: { getAbstractFileByPath: () => null } },
    store: {
      types: new Map(types.map((t) => [t.id, t])),
      typesByName: () => types,
      listsByFolder: (path: string) => path !== `${hidden}/`,
    },
    newNoteOf: (type: { id: string }) => started.push(`type:${type.id}`),
    newIn: (folder: string) => started.push(folder),
  } as unknown as Host;
  render(
    <Root host={host} path="">
      <div>
        <a href={href}>There</a>
        <button type="button">Beside it</button>
      </div>
    </Root>,
  );
  await act(async () => void fireEvent.contextMenu(screen.getByText("There")));
  const items = screen.queryAllByRole("menuitemradio");
  for (const item of items) fireEvent.click(item);
  return { offers: items.map((i) => i.textContent), started };
}

it("starts a note of the collection's type, or an ordinary one in its folder", async () => {
  expect(await menuAt(collectionHref(idea as never))).toEqual({
    offers: ["New idea", "New note"],
    started: ["type:idea", "ideas"],
  });
});

it("starts an ordinary note in a category or a folder", async () => {
  expect(await menuAt(categoryHref("Life"))).toEqual({ offers: ["New note"], started: ["life"] });
  cleanup();
  expect(await menuAt(folderHref("garden"))).toEqual({ offers: ["New note"], started: ["garden"] });
});

it("offers nothing where a note would be out of sight, or there is no one folder", async () => {
  expect((await menuAt(collectionHref(idea as never), "ideas")).offers).toEqual(["New idea"]);
  for (const href of [OTHER_HREF, JOURNAL_HREF]) {
    cleanup();
    document.body.replaceChildren();
    expect((await menuAt(href)).offers).toEqual([]);
  }
});

it("starts a note from the heading of a folder's list, also at the top of the vault", async () => {
  const startedIn = vi.fn();
  const host = {
    app: { vault: { getAbstractFileByPath: () => null } },
    store: { types: new Map(), typesByName: () => [], listsByFolder: () => true },
    newIn: startedIn,
  } as unknown as Host;
  render(
    <Root host={host} path="">
      {["projects/garden", ""].map((folder) => (
        <div key={folder} data-folder={folder}>
          <h2>List {folder}</h2>
        </div>
      ))}
    </Root>,
  );
  for (const heading of screen.getAllByRole("heading")) {
    await act(async () => void fireEvent.contextMenu(heading));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "New note" }));
  }
  expect(startedIn.mock.calls).toEqual([["projects/garden"], [""]]);
});

it("takes the small button beside a link for the link", async () => {
  await menuAt(folderHref("garden"));
  await act(async () => void fireEvent.contextMenu(screen.getByText("Beside it")));
  expect(screen.getAllByRole("menuitemradio")).toHaveLength(1);
});
