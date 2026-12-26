// The starter types as a person sees them: markdown in, cards and pages out.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseNote, parseTypeFile, type VaultType } from "@core/vault";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CardRenderer } from "../src/card-renderer.tsx";
import { CardsView } from "../src/cards-view.tsx";
import { CoverBand } from "../src/cover-band.tsx";
import { DetailPageRenderer, type DetailPageRendererProps } from "../src/detail-page-renderer.tsx";
import { byLetter, indexLetter, SectionedCardsView } from "../src/sectioned-cards-view.tsx";
import type { ViewRecord } from "../src/types.ts";
import { type CoverFace, coverFace } from "../src/utils/card.ts";

const now = new Date("2026-12-06T12:00:00Z");
const today = { now, timeZone: "UTC" };
const actions = { detailHref: (r: ViewRecord) => `#${r.id}` };

function starter(id: string): VaultType {
  const { type } = parseTypeFile(
    id,
    readFileSync(join(import.meta.dirname, `../../vault/types/${id}.md`), "utf8"),
  );
  if (!type) throw new Error(`the starter type ${id} does not parse`);
  return type;
}
const recipe = starter("recipe");
const person = starter("person");
const memory = starter("memory");

/** The record a note becomes. Photos resolve to /photos/<name>, except one that is missing. */
function note(type: VaultType, title: string, text: string): ViewRecord {
  const parsed = parseNote(type, text, {
    fileName: title,
    resolveImage: (t) => (t.includes("missing") ? null : { src: `/photos/${t}` }),
  });
  return { id: title, type: type.id, title, data: parsed.data };
}

const PAD_THAI = `---
kibako: recipe
cuisine: thai
tags: [weeknight, noodles, quick, spicy]
servings: 2
prep_time: 15
cook_time: 10
calories: 610
rating: 5
bookmarked: true
photo: "[[pad thai.jpg]]"
---
## Ingredients
- 200 g rice noodles (soaked)
- 2 eggs

## Method
1. Soak the noodles.
2. Fry everything.

## My tweaks
More tamarind.
`;
const padThai = note(recipe, "Pad Thai", PAD_THAI);
const plainThai = note(recipe, "Pad Thai", PAD_THAI.replace(/^photo:.*\n/m, ""));

const priya = note(
  person,
  "Priya Raman",
  `---
kibako: person
relationship: friend
role: Designer
company: Northwind
location: Leeds
birthday: 1990-12-18
interests: [running]
email: [priya@example.com]
---
## Things I said I'd do
- [x] Return the drill
- [ ] Book the table
- [ ] Send the deck (due 2026-12-11)
- [ ] Introduce her to Dev (due 2026-12-04)

## Conversations
- 2026-11-20 call: Talked about the new job

## Notes
Prefers texts.
`,
);
const tom = note(person, "Tom Okafor", "---\nkibako: person\n---\n");
const elodie = note(person, "Élodie", "---\nkibako: person\nbirthday: --12-07\n---\n");

const card = (type: VaultType, record: ViewRecord, props = {}) =>
  render(
    <CardRenderer
      data={record}
      config={type.view.collection.cards}
      actions={actions}
      {...today}
      {...props}
    />,
  );
const page = (type: VaultType, record: ViewRecord, props: Partial<DetailPageRendererProps> = {}) => {
  const cover = type.view.collection.cards.cover;
  return render(
    <DetailPageRenderer
      data={record}
      config={type.view.detail}
      cover={cover ? coverFace(cover, record.data, record.title ?? "") : undefined}
      {...today}
      {...props}
    />,
  );
};

describe("cards", () => {
  it("a recipe: photo with its label, total time, calories, rating, three tags, and the whole card is its link", () => {
    const { container } = card(recipe, padThai);
    const cover = container.querySelector("[data-cover]");
    expect(cover).toHaveAttribute("data-cover", "photo");
    expect(cover).toHaveTextContent(/^thai/);
    expect(cover?.querySelector("img")).toHaveAttribute("src", expect.stringContaining("pad thai.jpg"));
    expect(cover?.querySelector("button[aria-pressed='true']")).not.toBeNull();
    expect(screen.getByTitle("Total time")).toHaveTextContent("25 min");
    expect(screen.getByTitle("Calories")).toHaveTextContent("610");
    expect(screen.getByRole("img", { name: "5 out of 5" })).toBeInTheDocument();
    expect(screen.getByText("quick")).toBeInTheDocument();
    expect(screen.queryByText("spicy")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Pad Thai" })).toHaveAttribute("href", "#Pad Thai");
  });

  it("without a photo the band keeps its shape: a tint, the dish icon and the label", () => {
    const photo = card(recipe, padThai).container.querySelector("[data-cover='photo']");
    const tint = card(recipe, plainThai).container.querySelector<HTMLElement>("[data-cover='tint']");
    expect(photo?.className).toContain("aspect-[3/2]");
    expect(tint?.className).toContain("aspect-[3/2]");
    expect(tint?.style.getPropertyValue("--cover-bg")).toMatch(/^var\(--tint-\d\)$/);
    expect(tint?.querySelector("svg")?.closest("[aria-hidden]")).not.toBeNull();
    expect(tint?.querySelector("img")).toBeNull();
  });

  it("a photo that cannot load falls back to the tint, also when it failed before the page's script ran", () => {
    const { container } = card(recipe, padThai);
    fireEvent.error(container.querySelector("img") as HTMLImageElement);
    expect(container.querySelector("[data-cover]")).toHaveAttribute("data-cover", "tint");
    expect(container.querySelector("img")).toBeNull();

    const face: CoverFace = { style: {}, alt: "Salad", photo: { src: "/photos/gone.jpg", alt: "Salad" } };
    const complete = vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
    try {
      const early = render(<CoverBand face={face} variant="hero" />);
      expect(early.container.querySelector("[data-cover]")).toHaveAttribute("data-cover", "tint");
    } finally {
      complete.mockRestore();
    }
  });

  it("a grid loads its first row now, the first card first, and the rest lazily", () => {
    const records = ["1", "2", "3", "4", "5"].map((id) => ({ ...padThai, id }));
    const { container } = render(
      <CardsView records={records} config={recipe.view.collection.cards} actions={actions} {...today} />,
    );
    const imgs = [...container.querySelectorAll("img")];
    expect(imgs.map((i) => i.getAttribute("loading"))).toEqual(["eager", "eager", "eager", "eager", "lazy"]);
    expect(imgs.map((i) => i.getAttribute("fetchpriority"))).toEqual(["high", null, null, null, null]);
  });

  it("a person: initials, role and company, and the most pressing promise in amber", () => {
    const { container } = card(person, priya);
    expect(container).toHaveTextContent("PR");
    expect(screen.getByText("Designer").closest("p")).toHaveTextContent(/^Designer · Northwind$/);
    const due = screen.getByText("Introduce her to Dev").closest("li");
    expect(due).toHaveTextContent(/^Introduce her to Dev · was due 2 days ago$/);
    expect(due?.className).toContain("text-pending-foreground");
  });

  it("nothing on record: no signal line, and no invented nudge", () => {
    const { container } = card(person, tom);
    expect(container.querySelector("li")).toBeNull();
    expect(container).not.toHaveTextContent(/ago|since|last/i);
  });

  it("'today' is the reader's calendar day, not UTC's", () => {
    const late = new Date("2026-12-07T03:00:00Z"); // still Dec 6 in New York
    card(person, elodie, { now: late }).unmount();
    card(person, elodie, { now: late, timeZone: "America/New_York" });
    expect(screen.getByText("Birthday tomorrow")).toBeInTheDocument();
  });
});

describe("collections", () => {
  const sectioned = (type: VaultType, records: ViewRecord[]) => {
    const { cards, sections } = type.view.collection;
    if (!sections) throw new Error(`${type.id} has no sections`);
    return render(
      <SectionedCardsView
        records={records}
        config={cards}
        sections={sections}
        actions={actions}
        {...today}
      />,
    );
  };

  it("people: open promises a line each, then everyone A to Z under letters", () => {
    sectioned(person, [tom, priya, elodie]);
    const promises = screen.getByRole("region", { name: /Things I said I'd do/ });
    expect(within(promises).getAllByRole("listitem")[0]).toHaveTextContent(
      "Priya RamanIntroduce her to Dev · was due 2 days ago",
    );
    const everyone = screen.getByRole("region", { name: /Everyone/ });
    const names = within(everyone).getAllByRole("link");
    expect(names.map((a) => a.textContent)).toEqual(["Élodie", "Priya Raman", "Tom Okafor"]);
    const letters = within(everyone).getAllByRole("heading", { level: 3 });
    expect(letters.map((h) => h.textContent)).toEqual(["E", "P", "T"]);
    // Said once, above. A birthday is not.
    expect(within(everyone).queryByText(/Introduce her/)).not.toBeInTheDocument();
    expect(within(everyone).getByText("Birthday tomorrow")).toBeInTheDocument();
  });

  it("memories: the pinned ones lead and each is shown once", () => {
    const pin = memory.fields.find((f) => f.pin)?.key;
    const pinned = note(memory, "Metric units", `---\nkibako: memory\n${pin}: true\n---\n`);
    const other = note(memory, "Has a cat", "---\nkibako: memory\n---\n");
    sectioned(memory, [other, pinned]);
    expect(screen.getAllByRole("article")).toHaveLength(2);
    const [first] = screen.getAllByRole("region");
    expect(within(first as HTMLElement).getByRole("link")).toHaveTextContent("Metric units");
  });

  it("index letters drop accents and file anything else under #", () => {
    expect(indexLetter("Élodie")).toBe("E");
    expect(indexLetter("3 Musketeers")).toBe("#");
    expect(byLetter(["mum", "Marcus", "élodie", "2nd"], (s) => s).map((g) => [g.letter, g.items])).toEqual([
      ["#", ["2nd"]],
      ["E", ["élodie"]],
      ["M", ["Marcus", "mum"]],
    ]);
  });
});

describe("pages", () => {
  it("a recipe opens with its photo beside the title; the ingredients come before the method", () => {
    const { container } = page(recipe, padThai);
    const hero = container.querySelector("header");
    expect(hero).toContainElement(screen.getByRole("heading", { level: 1, name: "Pad Thai" }));
    const img = hero?.querySelector("img");
    expect(img).toHaveAttribute("fetchpriority", "high");
    const method = screen.getByRole("region", { name: "Method" });
    expect(container.querySelector("aside")?.compareDocumentPosition(method)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(screen.getByRole("region", { name: "My tweaks" })).toHaveTextContent("More tamarind.");
  });

  it("the person's own notes stay right after the method, before what comes later in the file", () => {
    page(recipe, note(recipe, "Pad Thai", `${PAD_THAI}\n## Cooked\n- 2026-11-14: too sweet\n`));
    const names = screen.getAllByRole("region").map((r) => r.getAttribute("aria-label"));
    expect(names.slice(-3)).toEqual(["Method", "My tweaks", "Cooked"]);
  });

  it("cooking mode: steps to tick one by one, Escape leaves", () => {
    page(recipe, padThai);
    const toggle = screen.getByRole("button", { name: /Cooking mode/ });
    const method = screen.getByRole("region", { name: "Method" });
    expect(within(method).queryAllByRole("button")).toHaveLength(0);
    fireEvent.click(toggle);
    const steps = within(method).getAllByRole("button");
    expect(steps[0]).toHaveAttribute("aria-current", "step");
    fireEvent.click(steps[0] as HTMLElement);
    expect(steps[0]).toHaveAttribute("aria-pressed", "true");
    expect(steps[1]).toHaveAttribute("aria-current", "step");
    // The key was meant for something beside the page.
    const beside = document.body.appendChild(document.createElement("div"));
    fireEvent.keyDown(beside, { key: "Escape" });
    beside.remove();
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
  });

  it("everything a person's note holds is on the page, and nothing it does not hold", () => {
    page(person, priya);
    for (const name of ["Things I said I'd do", "Conversations", "Interests", "Notes"])
      expect(screen.getByRole("region", { name })).toBeInTheDocument();
    expect(screen.getByText("Lives in").nextSibling).toHaveTextContent("Leeds");
    expect(screen.getByRole("heading", { name: "Things to remember", level: 2 })).toBeInTheDocument();
    for (const absent of ["How you met", "Dietary needs", "Gift ideas", "Phone"])
      expect(screen.queryByText(absent)).not.toBeInTheDocument();
  });

  it("promises in working order: overdue in amber, dated, undated, done", async () => {
    const patchField = vi.fn(async () => ({ ok: true as const }));
    page(person, priya, { patchField });
    const list = screen.getByRole("region", { name: "Things I said I'd do" });
    const rows = () => [...list.querySelectorAll("li")].map((li) => li.textContent);
    expect(rows()).toEqual([
      "Introduce her to Devwas due 2 days ago",
      "Send the deckdue Friday",
      "Book the table",
      "Return the drill",
    ]);
    expect(screen.getAllByText(/Introduce her to Dev/)).toHaveLength(1);
    expect(screen.getByText("was due 2 days ago").className).toContain("text-pending-foreground");
    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: /Introduce her/ }));
    });
    // Saved by its place in the note, not in the order shown.
    expect(patchField).toHaveBeenCalledWith(
      "data.things_i_said_i_d_do",
      expect.objectContaining({ what: "Introduce her to Dev", done: true }),
      3,
    );
  });

  it("a note with only a name says so in one quiet line, with no empty column", () => {
    const { container } = page(person, tom);
    expect(screen.getByText("Nothing else is saved here yet.")).toBeInTheDocument();
    expect(container.querySelector("aside")).toBeNull();
  });
});
