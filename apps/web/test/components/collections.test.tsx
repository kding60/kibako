import type { BoardSpec, CollectionSpec, CoverSpec, TableSpec } from "@core/domain";
import { fixtures, recipesPack, relationshipsPack } from "@core/packs";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardView, groupForBoard, OTHER_COLUMN } from "@/components/views/board-view";
import { CollectionRenderer } from "@/components/views/collection-renderer";
import { DetailPageRenderer } from "@/components/views/detail-page-renderer";
import { availableLayouts, pickLayout, ViewRegistry } from "@/components/views/registry";
import { TableView } from "@/components/views/table-view";
import { TimelineView } from "@/components/views/timeline-view";
import type { ViewRecord } from "@/components/views/types";
import { coverFace } from "@/lib/view-utils/card";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const rec = (id: string, data: Record<string, unknown>, updatedAt = "2026-01-01T00:00:00Z"): ViewRecord => ({
  id,
  packType: "test",
  title: String(data.name ?? id),
  data,
  updatedAt,
});

const people = [
  rec(
    "1",
    { name: "Sarah", company: "Acme", age: 40, type: "colleague", met: "2025-06-14" },
    "2026-01-03T00:00:00Z",
  ),
  rec("2", { name: "tom", age: 9, type: "friend", met: "2026-02-03" }, "2026-01-01T00:00:00Z"),
  rec("3", { name: "Alex", company: "Zeta", age: 100, met: "2024-01-01" }, "2026-01-02T00:00:00Z"),
];

describe("TableView", () => {
  const spec: TableSpec = {
    columns: [
      { field: "data.name", label: "Name", sortable: true },
      { field: "data.company", label: "Company", sortable: true },
      { field: "data.age", label: "Age", renderer: "number", sortable: true },
      { field: "data.type", label: "Type", renderer: "badge" },
    ],
  };
  const names = () =>
    screen
      .getAllByRole("row")
      .slice(1)
      .map((r) => within(r).getAllByRole("cell")[0]?.textContent);

  it("renders headers and one row per record; first cell links to detail", () => {
    render(<TableView records={people} config={spec} />);
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual([
      "Name",
      "Company",
      "Age",
      "Type",
    ]);
    expect(screen.getByRole("link", { name: "Sarah" })).toHaveAttribute("href", "/records/1");
  });

  it("sorts sortable columns asc/desc (case-insensitive, numeric), missing values last", () => {
    render(<TableView records={people} config={spec} />);
    fireEvent.click(screen.getByRole("button", { name: /Name/ }));
    expect(names()).toEqual(["Alex", "Sarah", "tom"]);
    expect(screen.getByRole("columnheader", { name: /Name/ })).toHaveAttribute("aria-sort", "ascending");
    fireEvent.click(screen.getByRole("button", { name: /Name/ }));
    expect(names()).toEqual(["tom", "Sarah", "Alex"]);
    // Numeric columns start descending (TanStack auto direction), then ascending.
    fireEvent.click(screen.getByRole("button", { name: /Age/ }));
    expect(names()).toEqual(["Alex", "Sarah", "tom"]);
    fireEvent.click(screen.getByRole("button", { name: /Age/ }));
    expect(names()).toEqual(["tom", "Sarah", "Alex"]);
    fireEvent.click(screen.getByRole("button", { name: /Company/ }));
    expect(names()[2]).toBe("tom");
  });

  it("non-sortable columns have no sort button", () => {
    render(<TableView records={people} config={spec} />);
    expect(screen.queryByRole("button", { name: /Type/ })).not.toBeInTheDocument();
  });

  it("row click calls onOpen", () => {
    const onOpen = vi.fn();
    render(<TableView records={people} config={spec} actions={{ onOpen }} />);
    const cell = screen.getAllByRole("row")[2]?.querySelectorAll("td")[2];
    if (cell) fireEvent.click(cell);
    expect(onOpen).toHaveBeenCalledWith(people[1]);
  });
});

describe("BoardView", () => {
  const spec: BoardSpec = {
    group_by: "data.type",
    columns: ["friend", "colleague", "family"],
    card: { type: "card", header: { title: "data.name" }, body: [] },
  };
  it("groups by group_by in configured column order; others and missing → Other", () => {
    const groups = groupForBoard([...people, rec("4", { name: "Pat", type: "mentor" })], spec);
    expect(groups.map((g) => [g.key, g.records.map((r) => r.id)])).toEqual([
      ["friend", ["2"]],
      ["colleague", ["1"]],
      ["family", []],
      [OTHER_COLUMN, ["3", "4"]],
    ]);
  });
  it("without configured columns, uses sorted distinct values", () => {
    const groups = groupForBoard(people, { group_by: "data.type" });
    expect(groups.map((g) => g.key)).toEqual(["colleague", "friend", OTHER_COLUMN]);
  });
  it("renders one labelled column per group with counts and cards", () => {
    render(<BoardView records={people} config={spec} />);
    const friend = screen.getByRole("region", { name: "Friend" });
    expect(within(friend).getByRole("link", { name: "tom" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: OTHER_COLUMN })).toHaveTextContent("Alex");
  });
});

describe("TimelineView", () => {
  it("orders by date_field desc", () => {
    render(
      <TimelineView
        records={people}
        config={{ date_field: "data.met", title_field: "data.name", body_field: "data.company" }}
      />,
    );
    expect(screen.getAllByRole("link").map((a) => a.textContent)).toEqual(["tom", "Sarah", "Alex"]);
  });
});

describe("registry + CollectionRenderer", () => {
  const config: CollectionSpec = {
    default_layout: "cards",
    cards: { type: "card", header: { title: "data.name" }, body: [] },
    table: { columns: [{ field: "data.name", label: "Name" }] },
    sort: { field: "data.name", dir: "asc" },
  };
  it("resolves every layout and lists only available ones", () => {
    for (const l of ["cards", "table", "board", "timeline"] as const)
      expect(ViewRegistry.resolve(l)).toBeTypeOf("function");
    expect(availableLayouts(config)).toEqual(["cards", "table"]);
    expect(pickLayout(config, "table")).toBe("table");
    expect(pickLayout(config, "board")).toBe("cards");
    expect(pickLayout(config, "<script>")).toBe("cards");
    expect(pickLayout(config, null)).toBe("cards");
  });
  it("applies config.sort unless preserveOrder", () => {
    const { unmount } = render(<CollectionRenderer records={people} config={config} />);
    expect(screen.getAllByRole("article").map((a) => a.textContent)).toEqual(["Alex", "Sarah", "tom"]);
    unmount();
    render(<CollectionRenderer records={people} config={config} preserveOrder />);
    expect(screen.getAllByRole("article").map((a) => a.textContent)).toEqual(["Sarah", "tom", "Alex"]);
  });
  it("defaults to updated_at desc when no sort is configured", () => {
    render(<CollectionRenderer records={people} config={{ ...config, sort: undefined }} />);
    expect(screen.getAllByRole("article").map((a) => a.textContent)).toEqual(["Sarah", "Alex", "tom"]);
  });
  it("switches to the requested layout", () => {
    render(<CollectionRenderer records={people} config={config} layout="table" />);
    expect(screen.getByRole("table")).toBeInTheDocument();
  });
});

describe("starter packs: default views render every fixture record", () => {
  const cases = [
    { pack: relationshipsPack, records: fixtures.relationships },
    { pack: recipesPack, records: fixtures.recipes },
  ];
  for (const { pack, records } of cases) {
    const viewRecords: ViewRecord[] = records.map((data, i) => ({
      id: `${pack.type}-${i}`,
      packType: pack.type,
      data: structuredClone(data) as Record<string, unknown>,
      updatedAt: `2026-01-0${i + 1}T00:00:00Z`,
    }));

    it(`${pack.type}: every available collection layout`, () => {
      for (const layout of availableLayouts(pack.view.collection)) {
        const { unmount } = render(
          <CollectionRenderer records={viewRecords} config={pack.view.collection} layout={layout} />,
        );
        const titleKey = pack.titleField;
        for (const r of viewRecords)
          expect(screen.getAllByText(String(r.data[titleKey])).length).toBeGreaterThan(0);
        unmount();
      }
    });

    it(`${pack.type}: detail page for every fixture`, () => {
      for (const r of viewRecords) {
        const { unmount, container } = render(
          <DetailPageRenderer data={r} config={pack.view.detail} now={new Date("2026-12-06T00:00:00Z")} />,
        );
        expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(String(r.data[pack.titleField]));
        expect(container.querySelector("script")).toBeNull();
        unmount();
      }
    });
  }

  it("relationships detail shows touchpoints newest first and gift checklist state", () => {
    const sarah = fixtures.relationships[0];
    render(
      <DetailPageRenderer
        data={{ id: "s", packType: "relationships", data: structuredClone(sarah) as Record<string, unknown> }}
        config={relationshipsPack.view.detail}
        now={new Date("2026-12-06T00:00:00Z")}
      />,
    );
    const touchpoints = screen.getByRole("region", { name: "Conversations" });
    // Entries carry a <time>; "Today" and the quiet gaps between entries do not.
    const items = within(touchpoints)
      .getAllByRole("listitem")
      .filter((li) => li.querySelector("time"));
    expect(items[0]).toHaveTextContent("Kalymnos");
    expect(items.at(-1)).toHaveTextContent("React Summit");
    expect(screen.getByRole("checkbox", { name: "Chalk bag" })).toBeChecked();
  });

  it("recipes detail: numbered steps, scalable ingredients, link + rating", () => {
    const padThai = fixtures.recipes[0];
    render(
      <DetailPageRenderer
        data={{ id: "p", packType: "recipes", data: structuredClone(padThai) as Record<string, unknown> }}
        config={recipesPack.view.detail}
      />,
    );
    expect(screen.getByRole("region", { name: "Method" }).querySelectorAll("li")).toHaveLength(5);
    // With a servings count the scaler offers portions (spec 01 servings_field).
    const serves = screen.getByRole("group", { name: "Serves" });
    expect(
      within(serves)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["1", "2", "4", "8"]);
    // The tweaks are set as the person's own note; the cooking-mode toggle is offered beside the strip.
    expect(screen.getByRole("region", { name: "Your tweaks" })).toHaveAttribute("data-style", "note");
    expect(screen.getByRole("button", { name: /Cooking mode/ })).toHaveAttribute("aria-pressed", "false");
    // The source link: one copy in the sidebar (lg+), one at the end of the page below lg (CSS).
    const links = screen.getAllByRole("link", { name: /example\.com/ });
    expect(links).toHaveLength(2);
    for (const link of links) expect(link).toHaveAttribute("rel", "noopener noreferrer nofollow");
    expect(screen.getByRole("img", { name: "4 out of 5" })).toBeInTheDocument();
  });
});

describe("detail page: sparse records collapse cleanly (bug sweep 2026-12-07)", () => {
  const person = (data: Record<string, unknown>) => ({ id: "p", packType: "relationships", data });
  const detail = relationshipsPack.view.detail;

  it("shows every field the record holds, and no rows or headings for the ones it does not", () => {
    const { container } = render(
      <DetailPageRenderer
        data={person({
          name: "Mum",
          location: "Manchester, UK",
          touchpoints: [{ date: "2026-11-29", summary: "Sunday call.", channel: "call" }],
          dietary_restrictions: [],
          interests: [],
          gift_ideas: [],
        })}
        config={detail}
        now={new Date("2026-12-06T00:00:00Z")}
      />,
    );
    expect(screen.getByRole("region", { name: "Conversations" })).toHaveTextContent("Sunday call.");
    expect(screen.getByText("Lives in").nextSibling).toHaveTextContent("Manchester, UK");
    for (const absent of ["How you met", "Birthday", "Notes", "Dietary needs", "Interests", "Gift ideas"]) {
      expect(screen.queryByText(absent)).not.toBeInTheDocument();
    }
    expect(container).not.toHaveTextContent("—");
    expect(container.querySelector("aside")).not.toBeNull();
  });

  it("every stored relationships field is on the page (header, strip or a block)", () => {
    const sarah = structuredClone(fixtures.relationships[0]) as Record<string, unknown>;
    const { container } = render(
      <DetailPageRenderer data={person(sarah)} config={detail} now={new Date("2026-12-06T00:00:00Z")} />,
    );
    for (const section of [
      "Things you said you'd do",
      "Conversations",
      "Notes",
      "Dietary needs",
      "Interests",
      "Gift ideas",
      "Ways to reach them",
    ]) {
      expect(screen.getByRole("region", { name: section })).toBeInTheDocument();
    }
    for (const label of ["Lives in", "How you met", "Birthday"]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    // The last contact on record is in the "why now" strip, worded for what the app can know.
    expect(container).toHaveTextContent(/Last noted 2 weeks ago, as far as Kibako knows/);
    expect(container).not.toHaveTextContent(/Last spoke|catch-up/);
    expect(container).toHaveTextContent(/Send her the platform team article · was due 2 days ago/);
    expect(container).toHaveTextContent(String(sarah.company));
    expect(container).toHaveTextContent(String(sarah.role));
    expect(screen.getByRole("heading", { name: "Things to remember", level: 2 })).toBeInTheDocument();
  });

  it("the strip leads with why now: a follow-up due, a near birthday with its gift idea, the last contact on record", () => {
    render(
      <DetailPageRenderer
        data={person({
          name: "Priya",
          birthday: "1990-12-11",
          last_contact_date: "2026-10-12",
          touchpoints: [{ date: "2026-09-01", summary: "Call" }],
          gift_ideas: [{ idea: "Glaze", purchased: false }],
          follow_ups: [{ what: "Send the glaze link", due: "2026-12-10", done: false }],
        })}
        config={detail}
        now={new Date("2026-12-08T00:00:00Z")}
      />,
    );
    expect(screen.getByText("Send the glaze link · due Thursday")).toBeInTheDocument();
    expect(screen.getByText("Birthday Friday · 1 gift idea")).toBeInTheDocument();
    expect(screen.getByText("Last noted 8 weeks ago, as far as Kibako knows")).toBeInTheDocument();
    // The gift idea is already on the birthday line.
    expect(screen.queryByText("1 gift idea to buy")).not.toBeInTheDocument();
  });

  it("follow-ups: a checklist in working order, due dates in words, overdue in amber, done last", () => {
    render(
      <DetailPageRenderer
        data={person({
          name: "Sam",
          follow_ups: [
            { what: "Return the drill", done: true },
            { what: "Book the table", done: false },
            { what: "Send the deck", due: "2026-12-11", done: false },
            { what: "Intro to Dev", due: "2026-12-04", done: false },
          ],
        })}
        config={detail}
        actions={{ patchField: async () => ({ ok: true }) }}
        now={new Date("2026-12-07T12:00:00Z")}
      />,
    );
    const list = screen.getByRole("region", { name: "Things you said you'd do" });
    const rows = Array.from(list.querySelectorAll("li")).map((li) => li.textContent);
    expect(rows).toEqual([
      "Intro to Devwas due 3 days ago",
      "Send the deckdue Friday",
      "Book the table",
      "Return the drill",
    ]);
    expect(screen.getByText("was due 3 days ago").className).toContain("text-pending-foreground");
    expect(screen.getByRole("checkbox", { name: /Return the drill/ })).toBeChecked();
  });

  it("ticking a follow-up saves the whole list with that item done (the stored index, not the shown order)", async () => {
    const follow_ups = [
      { what: "Book the table", done: false },
      { what: "Intro to Dev", due: "2026-12-04", done: false },
    ];
    const patchField = vi.fn(async () => ({ ok: true as const }));
    render(
      <DetailPageRenderer
        data={person({ name: "Sam", follow_ups })}
        config={detail}
        actions={{ patchField }}
        now={new Date("2026-12-07T12:00:00Z")}
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: /Intro to Dev/ }));
    });
    expect(patchField).toHaveBeenCalledWith("data.follow_ups", [
      { what: "Book the table", done: false },
      { what: "Intro to Dev", due: "2026-12-04", done: true },
    ]);
    // Done items move to the end of the list, struck through.
    const rows = Array.from(
      screen.getByRole("region", { name: "Things you said you'd do" }).querySelectorAll("li"),
    );
    expect(rows.map((li) => li.textContent)).toEqual(["Book the table", "Intro to Dev"]);
  });

  it("contact details are quiet actions: mailto, tel, and http(s) links in a new tab with the domain shown", () => {
    render(
      <DetailPageRenderer
        data={person({
          name: "Sam",
          emails: ["sam@example.com", "bad?cc=x@evil.example"],
          phone: "+44 (20) 7946-0000",
          links: [
            { label: "LinkedIn", url: "https://www.linkedin.com/in/sam" },
            { label: "Evil", url: "javascript:alert(1)" },
          ],
        })}
        config={detail}
      />,
    );
    const contact = screen.getByRole("region", { name: "Ways to reach them" });
    const links = within(contact).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "mailto:sam@example.com",
      "tel:+442079460000",
      "https://www.linkedin.com/in/sam",
    ]);
    const web = links[2] as HTMLElement;
    expect(web.getAttribute("target")).toBe("_blank");
    expect(web.getAttribute("rel")).toContain("noopener noreferrer");
    expect(web).toHaveTextContent("LinkedIn");
    expect(web).toHaveTextContent("linkedin.com");
    expect(web).toHaveTextContent("(opens in a new tab)");
    expect(contact).not.toHaveTextContent("Evil");
  });

  it("no touchpoints: an invitation to log the first one, not an empty column", () => {
    render(
      <DetailPageRenderer
        data={person({ name: "Jamie", notes: "Met once.", touchpoints: [] })}
        config={detail}
        addEntry={<button type="button">Add a touchpoint</button>}
      />,
    );
    expect(screen.getByRole("region", { name: "Conversations" })).toHaveTextContent("Nothing noted yet.");
    expect(screen.getByRole("button", { name: "Add a touchpoint" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Notes" })).toBeInTheDocument();
  });

  it("main blocks only (generic config): one column, no empty aside", () => {
    const { container } = render(
      <DetailPageRenderer
        data={person({ name: "Jamie", notes: "Met once." })}
        config={{ ...detail, main: [{ type: "markdown", title: "Notes", field: "data.notes" }], sidebar: [] }}
      />,
    );
    expect(screen.getByRole("region", { name: "Notes" })).toBeInTheDocument();
    expect(container.querySelector("aside")).toBeNull();
    expect(container.querySelector("[class*='lg:grid-cols']")).toBeNull();
  });

  it("only sidebar facts: they become the body instead of sitting beside an empty column", () => {
    const { container } = render(
      <DetailPageRenderer
        data={person({ name: "Jamie", location: "Leeds" })}
        config={{ ...detail, main: [], sidebar_title: undefined }}
      />,
    );
    expect(screen.getByText("Lives in").nextSibling).toHaveTextContent("Leeds");
    expect(container.querySelector("aside")).toBeNull();
  });

  it("a record with only a name says so in one quiet line", () => {
    render(<DetailPageRenderer data={person({ name: "Jamie" })} config={{ ...detail, main: [] }} />);
    expect(screen.getByText("Nothing else is saved here yet.")).toBeInTheDocument();
  });

  it("a cover makes the header a hero: the band (photo, preloaded), then the title and the credit; the sidebar can lead", () => {
    const padThai = structuredClone(fixtures.recipes[0]) as Record<string, unknown>;
    const cover = coverFace(
      recipesPack.view.collection.cards?.cover as CoverSpec,
      padThai,
      "Weeknight Pad Thai",
    );
    const { container } = render(
      <DetailPageRenderer
        data={{ id: "p", packType: "recipes", data: padThai }}
        config={recipesPack.view.detail}
        cover={cover}
      />,
    );
    const hero = container.querySelector("header");
    const band = hero?.querySelector("[data-cover='photo']");
    expect(band?.textContent).toBe("thai"); // the label, capitalised by CSS
    const img = band?.querySelector("img");
    expect(img?.getAttribute("alt")).toBe("Pad thai with lime and peanuts");
    expect(img?.getAttribute("loading")).not.toBe("lazy");
    expect(img?.getAttribute("fetchpriority")).toBe("high");
    expect(hero).toContainElement(screen.getByRole("heading", { level: 1, name: "Weeknight Pad Thai" }));
    const credit = screen.getByRole("link", {
      name: "Photo: A. Photographer, CC BY 2.0, via Wikimedia Commons",
    });
    expect(credit).toHaveAttribute("href", "https://commons.wikimedia.org/wiki/File:Example_pad_thai.jpg");
    expect(credit).toHaveAttribute("rel", "noopener noreferrer nofollow");
    // Photo-first header: the photo is its own picture (3:2, not a strip), and the numbers and the
    // cooking-mode toggle sit in the header (beside the photo from md; the strip under both until xl). 3:2 at every width: the
    // photo is never cropped beyond its file.
    expect(band?.className).toContain("aspect-[3/2]");
    expect(band?.className).not.toMatch(/aspect-video|\bh-\[/);
    expect(hero?.className).toContain("md:grid-cols-");
    expect(hero).toContainElement(screen.getByRole("button", { name: /Cooking mode/ }));
    // Ingredients (the sidebar) come before the method in reading order.
    const aside = container.querySelector("aside");
    const method = screen.getByRole("region", { name: "Method" });
    expect(aside?.compareDocumentPosition(method)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
});

describe("DetailPageRenderer: a recipe without a photo (2026-12-08)", () => {
  it("has the identical 3:2 slot beside the title, filled with tint, dish icon and cuisine label", () => {
    const spec = recipesPack.view.collection.cards?.cover as CoverSpec;
    const withPhoto = structuredClone(fixtures.recipes[0]) as Record<string, unknown>;
    const without = structuredClone(withPhoto);
    delete without.photo;
    const page = (data: Record<string, unknown>) =>
      render(
        <DetailPageRenderer
          data={{ id: "p", packType: "recipes", data }}
          config={recipesPack.view.detail}
          cover={coverFace(spec, data, "Pad Thai")}
        />,
      ).container;
    const a = page(withPhoto);
    const b = page(without);
    const headerA = a.querySelector("header");
    const headerB = b.querySelector("header");
    // Same spread, same slot: only what fills the slot differs.
    expect(headerB?.className).toBe(headerA?.className);
    const slotA = a.querySelector("figure [data-cover='photo']");
    const slotB = b.querySelector("figure [data-cover='tint']");
    expect(slotB?.className).toBe(slotA?.className);
    expect(slotB?.className).toContain("aspect-[3/2]");
    expect(slotB?.querySelector("svg.cover-icon")?.closest("[aria-hidden]")).not.toBeNull();
    expect(slotB?.textContent).toMatch(/thai/i); // the cuisine label, where the photo's sits
    expect(b.querySelector("img")).toBeNull();
    // A credit line only when the photo has a credit.
    expect(b.querySelector("figcaption")).toBeNull();
    // The strip sits in the header for both, as with a photo.
    expect(headerB).toContainElement(within(b).getByRole("button", { name: /Cooking mode/ }));
  });
});

describe("TableView: sideways scroll affordance (bug sweep 2026-12-07)", () => {
  const spec: TableSpec = { columns: [{ field: "data.name", label: "Name" }] };
  const rows = [{ id: "1", packType: "relationships", data: { name: "Ada" } }];
  const pack = { type: "relationships", displayName: "Relationships" };
  const sizes = { scrollWidth: 0, clientWidth: 0 };
  let notify: () => void = () => {};

  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          notify = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(() => sizes.scrollWidth);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => sizes.clientWidth);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("a table that fits is not a focus stop and has no region role", () => {
    Object.assign(sizes, { scrollWidth: 800, clientWidth: 800 });
    const { container } = render(<TableView records={rows} config={spec} pack={pack} />);
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
    expect(container.querySelector("[tabindex]")).toBeNull();
  });

  it("a table wider than its box becomes a labelled, focusable region with edge cues; back when it fits again", () => {
    Object.assign(sizes, { scrollWidth: 900, clientWidth: 358 });
    render(<TableView records={rows} config={spec} pack={pack} />);
    const region = screen.getByRole("region", { name: /Relationships table\. Scroll sideways/ });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(region.className).toContain("overflow-x-auto");
    expect(region.style.backgroundAttachment).toBe("local, local, scroll, scroll");
    region.focus();
    expect(region).toHaveFocus();

    Object.assign(sizes, { scrollWidth: 358, clientWidth: 358 });
    act(() => notify());
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
  });
});
