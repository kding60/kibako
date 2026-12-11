// Card design (2026-12-06): signal rules, tints/initials/subtitles/summed facts, the new card
// elements in the renderer, and the customize drawer only saving sections that differ.
import { type CardSpec, resolveViewConfig, type SignalRule } from "@core/domain";
import { recipesPack, relationshipsPack } from "@core/packs";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { buildOverride } from "@/components/app/customize-view-drawer";
import { CardRenderer } from "@/components/views/card-renderer";
import { CardsView } from "@/components/views/cards-view";
import { CoverBand } from "@/components/views/cover-band";
import { ViewIcon } from "@/components/views/icons";
import {
  type CoverFace,
  factValue,
  initialOf,
  initialsOf,
  subtitleText,
  TINT_COUNT,
  tintIndex,
} from "@/lib/view-utils/card";
import { formatDuration } from "@/lib/view-utils/format";
import { jsonEqual } from "@/lib/view-utils/objects";
import { evaluateSignals, relativeDays } from "@/lib/view-utils/signals";

const now = new Date("2026-12-06T15:00:00Z");

describe("evaluateSignals", () => {
  const birthday: SignalRule = {
    when: "upcoming",
    field: "data.birthday",
    within_days: 30,
    annual: true,
    label: "Birthday {relative}",
    icon: "cake",
    tone: "accent",
  };
  const text = (rules: SignalRule[], data: Record<string, unknown>, extra: { createdAt?: string } = {}) =>
    evaluateSignals(rules, { data, ...extra }, { now }).map((s) => s.text);

  it("upcoming: annual dates and --MM-DD roll to the next occurrence; outside the window → nothing", () => {
    expect(text([birthday], { birthday: "1988-12-18" })).toEqual(["Birthday in 12 days"]);
    expect(text([birthday], { birthday: "--12-07" })).toEqual(["Birthday tomorrow"]);
    expect(text([birthday], { birthday: "--12-06" })).toEqual(["Birthday today"]);
    expect(text([birthday], { birthday: "--01-02" })).toEqual(["Birthday in 4 weeks"]); // next year
    expect(text([birthday], { birthday: "--12-05" })).toEqual([]); // just passed: next is ~1 year away
    expect(text([birthday], { birthday: "--03-07" })).toEqual([]);
    expect(text([birthday], { birthday: "not a date" })).toEqual([]);
    expect(text([birthday], {})).toEqual([]);
  });

  it("upcoming without annual uses the date itself (past dates never match)", () => {
    const rule: SignalRule = { when: "upcoming", field: "data.due", within_days: 7, label: "Due {relative}" };
    expect(text([rule], { due: "2026-12-09" })).toEqual(["Due in 3 days"]);
    expect(text([rule], { due: "2025-12-09" })).toEqual([]);
  });

  it("older_than: only dates at least N days ago", () => {
    const rule: SignalRule = {
      when: "older_than",
      field: "data.last",
      days: 60,
      label: "Last spoke {relative}",
    };
    expect(text([rule], { last: "2026-08-21" })).toEqual(["Last spoke 4 months ago"]);
    expect(text([rule], { last: "2026-11-20" })).toEqual([]);
    expect(text([rule], { last: "2027-01-01" })).toEqual([]);
  });

  it("present / at_least / count_at_least (with where + singular label) / created_within", () => {
    expect(text([{ when: "present", field: "data.notes", label: "Has notes" }], { notes: "" })).toEqual([]);
    expect(text([{ when: "present", field: "data.notes", label: "Note: {value}" }], { notes: "hi" })).toEqual(
      ["Note: hi"],
    );
    expect(
      text([{ when: "present", field: "data.last", label: "Last spoke {relative}" }], { last: "2026-11-29" }),
    ).toEqual(["Last spoke 7 days ago"]);
    const fav: SignalRule = { when: "at_least", field: "data.rating", value: 5, label: "Favourite" };
    expect(text([fav], { rating: 5 })).toEqual(["Favourite"]);
    expect(text([fav], { rating: 4 })).toEqual([]);
    const gifts: SignalRule = {
      when: "count_at_least",
      field: "data.gifts",
      min: 1,
      where: { key: "purchased", equals: false },
      label: "{count} gift ideas to buy",
      label_one: "1 gift idea to buy",
    };
    const g = (purchased: boolean) => ({ idea: "x", purchased });
    expect(text([gifts], { gifts: [g(false), g(true), g(false)] })).toEqual(["2 gift ideas to buy"]);
    expect(text([gifts], { gifts: [g(false), g(true)] })).toEqual(["1 gift idea to buy"]);
    expect(text([gifts], { gifts: [g(true)] })).toEqual([]);
    expect(text([gifts], { gifts: "not an array" })).toEqual([]);
    const added: SignalRule = { when: "created_within", days: 3, label: "Added {relative}" };
    expect(text([added], {}, { createdAt: "2026-12-05T09:00:00Z" })).toEqual(["Added yesterday"]);
    expect(text([added], {}, { createdAt: "2026-11-20T09:00:00Z" })).toEqual([]);
    expect(text([added], {})).toEqual([]);
  });

  it("a rule whose label token has no value does not match (no literal {count} on screen)", () => {
    const rules: SignalRule[] = [
      { when: "present", field: "data.notes", label: "Notes {relative}" }, // not a date → no {relative}
      { when: "upcoming", field: "data.due", within_days: 9, label: "{count} due" }, // no {count} for dates
      { when: "present", field: "data.notes", label: "Has notes" },
    ];
    expect(text(rules, { notes: "hello", due: "2026-12-08" })).toEqual(["Has notes"]);
  });

  it("first matching rules win, up to max; tone defaults to neutral", () => {
    const rules: SignalRule[] = [
      { when: "present", field: "data.a", label: "A", tone: "warn", icon: "gift" },
      { when: "present", field: "data.b", label: "B" },
      { when: "present", field: "data.c", label: "C" },
    ];
    expect(evaluateSignals(rules, { data: { b: 1, c: 1 } }, { now })).toEqual([
      { text: "B", tone: "neutral" },
    ]);
    expect(evaluateSignals(rules, { data: { a: 1, b: 1, c: 1 } }, { now }, 2)).toEqual([
      { text: "A", tone: "warn", icon: "gift" },
      { text: "B", tone: "neutral" },
    ]);
  });

  it("relativeDays scales units", () => {
    expect([350, -360].map(relativeDays)).toEqual(["next year", "last year"]);
    expect([0, 1, -1, 12, 20, -90, 400].map(relativeDays)).toEqual([
      "today",
      "tomorrow",
      "yesterday",
      "in 12 days",
      "in 3 weeks",
      "3 months ago",
      "next year",
    ]);
  });
});

describe("card helpers", () => {
  it("tintIndex is stable, case/space-insensitive and in range", () => {
    expect(tintIndex("Thai")).toBe(tintIndex(" thai "));
    for (const v of ["thai", "italian", "", "日本"]) {
      expect(tintIndex(v)).toBeGreaterThanOrEqual(0);
      expect(tintIndex(v)).toBeLessThan(TINT_COUNT);
    }
  });

  it("initials", () => {
    expect(initialsOf("Sarah Jenkins")).toBe("SJ");
    expect(initialsOf("Elena María García")).toBe("EG");
    expect(initialsOf("Mum")).toBe("M");
    expect(initialsOf("  ")).toBe("");
    expect(initialOf("“Weeknight” Pad Thai")).toBe("W");
    expect(initialOf("élan")).toBe("É");
    expect(initialOf("ivan")).toBe("I"); // fixed locale (a Turkish browser would give "İ")
  });

  it("formatDuration: minutes → min / h / h min", () => {
    expect([0, 25, 59.6, 60, 90, 240, -5].map(formatDuration)).toEqual([
      "0 min",
      "25 min",
      "1 h",
      "1 h",
      "1 h 30 min",
      "4 h",
      "0 min",
    ]);
  });

  it("joined subtitles skip missing parts; summed facts add the numbers present", () => {
    const spec = { fields: ["data.role", "data.company"], separator: " at " };
    expect(subtitleText({ role: "CTO", company: "Northwind" }, spec)).toBe("CTO at Northwind");
    expect(subtitleText({ company: "Northwind" }, spec)).toBe("Northwind");
    expect(subtitleText({}, spec)).toBeUndefined();
    expect(subtitleText({ cuisine: "thai" }, "data.cuisine")).toBe("thai");
    expect(factValue({ a: 15, b: 10 }, ["data.a", "data.b"])).toBe(25);
    expect(factValue({ a: 15 }, ["data.a", "data.b"])).toBe(15);
    expect(factValue({}, ["data.a", "data.b"])).toBeUndefined();
  });
});

describe("CardRenderer with the pack designs", () => {
  const recipeCard = recipesPack.view.collection.cards as CardSpec;
  const personCard = relationshipsPack.view.collection.cards as CardSpec;

  it("recipe: cover with cuisine label + dish icon (no photo), total time, calories, rating, one signal", () => {
    const { container } = render(
      <CardRenderer
        now={now}
        config={recipeCard}
        data={{
          id: "r1",
          packType: "recipes",
          createdAt: "2026-10-01T00:00:00Z",
          data: {
            title: "Weeknight Pad Thai",
            cuisine: "thai",
            prep_time_minutes: 15,
            cook_time_minutes: 10,
            macros: { calories: 610 },
            rating: 5,
            personal_tweaks: "more tamarind",
            tags: ["a", "b", "c", "d"],
            bookmarked: true,
          },
        }}
      />,
    );
    const cover = container.querySelector("[data-cover]");
    expect(cover?.getAttribute("data-cover")).toBe("tint");
    expect(cover?.textContent).toMatch(/^thai/); // label (capitalised by CSS), then the bookmark's name
    expect((cover as HTMLElement).style.getPropertyValue("--cover-bg")).toMatch(/^var\(--tint-\d\)$/);
    // No photo: the dish's line icon (noodles: a bowl with chopsticks), decorative; no ruled stock,
    // no initial.
    expect(cover?.querySelector("svg.lucide-bowl-chopsticks")?.closest("[aria-hidden]")).not.toBeNull();
    expect(container.querySelector("img")).toBeNull();
    // The bookmark toggle sits on the cover.
    expect(cover?.querySelector("button[aria-pressed='true']")).not.toBeNull();
    expect(screen.getByTitle("Total time").textContent).toContain("25 min");
    expect(screen.getByTitle("Calories per serving").textContent).toContain("610");
    expect(screen.getByText("One of your favourites")).toBeTruthy();
    expect(screen.queryByText("Has your tweaks")).toBeNull(); // max 1 signal
    expect(screen.queryByText("d")).toBeNull(); // tags capped at 3
    // Whole card opens the record (no separate "View Recipe" button).
    expect(screen.getByRole("link", { name: "Weeknight Pad Thai" }).getAttribute("href")).toBe("/records/r1");
  });

  it("recipe with an uploaded photo: the same 3:2 band, a plain <img srcset> of the stored sizes (lazy, same-origin, alt = the dish), label on a scrim", () => {
    const photo = {
      src: "/media/0b9e5c1a-3f4d-4e8a-9c2b-7d6e5f4a3b21",
      alt: "Pad thai with lime and peanuts",
      credit: {
        author: "Jane Doe",
        license: "CC BY 2.0",
        source_url: "https://commons.wikimedia.org/wiki/File:X.jpg",
      },
    };
    const { container } = render(
      <CardRenderer
        now={now}
        config={recipeCard}
        data={{
          id: "r1",
          packType: "recipes",
          data: { title: "Weeknight Pad Thai", cuisine: "thai", photo },
        }}
      />,
    );
    const cover = container.querySelector("[data-cover]");
    expect(cover?.getAttribute("data-cover")).toBe("photo");
    expect(cover?.className).toContain("aspect-[3/2]"); // a photographic shape, the same as the tint's
    const img = cover?.querySelector("img");
    expect(img?.getAttribute("alt")).toBe("Pad thai with lime and peanuts");
    expect(img?.getAttribute("loading")).toBe("lazy");
    expect(img?.getAttribute("fetchpriority")).toBeNull();
    // sizes follows the cover grid (2026-12-08): 4 across from xl (268px at most), 3 from lg, 2 from sm.
    expect(img?.getAttribute("sizes")).toMatch(
      /^\(min-width: 1488px\) 268px, \(min-width: 1280px\) calc\(25vw - 104px\), \(min-width: 1024px\) calc\(33\.33vw/,
    );
    // Same origin, through the authenticated media route; one stored size per srcset entry.
    const id = "0b9e5c1a-3f4d-4e8a-9c2b-7d6e5f4a3b21";
    expect(img?.getAttribute("src")).toBe(`/media/${id}?size=m`);
    expect(img?.getAttribute("srcset")).toBe(
      `/media/${id}?size=s 480w, /media/${id}?size=m 1200w, /media/${id}?size=l 1600w`,
    );
    expect(img?.className).toContain("object-cover");
    expect(cover?.querySelector(".cover-scrim")).not.toBeNull();
    expect(cover?.querySelector("svg.cover-icon")).toBeNull();
    // The bookmark still sits on the cover, above the photo.
    expect(cover?.querySelector("button[aria-pressed]")).not.toBeNull();
  });

  it("cards keep one shape: the tint cover has the photo's 3:2 too; the first row loads eagerly", () => {
    const first = render(
      <CardRenderer
        now={now}
        config={recipeCard}
        eagerCover
        priorityCover
        data={{
          id: "r0",
          packType: "recipes",
          data: {
            title: "Shakshuka",
            photo: { src: "/media/00000000-0000-4000-8000-000000000001", alt: "Shakshuka" },
          },
        }}
      />,
    );
    const firstImg = first.container.querySelector("img");
    expect(firstImg?.getAttribute("loading")).toBe("eager");
    expect(firstImg?.getAttribute("fetchpriority")).toBe("high");
    const { container } = render(
      <CardRenderer
        now={now}
        config={recipeCard}
        eagerCover
        data={{
          id: "r1",
          packType: "recipes",
          data: {
            title: "Weeknight Pad Thai",
            photo: { src: "/media/00000000-0000-4000-8000-000000000002", alt: "Pad thai" },
          },
        }}
      />,
    );
    expect(container.querySelector("img")?.getAttribute("loading")).toBe("eager");
    expect(container.querySelector("img")?.getAttribute("fetchpriority")).toBeNull();
    const tint = render(
      <CardRenderer
        now={now}
        config={recipeCard}
        data={{ id: "r2", packType: "recipes", data: { title: "Greek Salad" } }}
      />,
    );
    expect(tint.container.querySelector("[data-cover='tint']")?.className).toContain("aspect-[3/2]");
  });

  it("a grid loads its first row (4 on a desktop) now, the first card first, and the rest lazily", () => {
    const records = ["1", "2", "3", "4", "5"].map((n) => ({
      id: n,
      packType: "recipes",
      data: {
        title: `Dish ${n}`,
        photo: { src: `/media/00000000-0000-4000-8000-00000000000${n}`, alt: `Dish ${n}` },
      },
    }));
    const { container } = render(<CardsView records={records} config={recipeCard} now={now} />);
    const imgs = [...container.querySelectorAll("img")];
    expect(imgs.map((i) => i.getAttribute("loading"))).toEqual(["eager", "eager", "eager", "eager", "lazy"]);
    expect(imgs.map((i) => i.getAttribute("fetchpriority"))).toEqual(["high", null, null, null, null]);
    // Cover cards: 1 / 2 (sm) / 3 (lg) / 4 (xl) columns (2026-12-08).
    expect(container.firstElementChild?.className).toContain("xl:grid-cols-4");
  });

  it("a photo whose file fails to load falls back to the tint and dish icon (label stays legible)", () => {
    const { container } = render(
      <CardRenderer
        now={now}
        config={recipeCard}
        data={{
          id: "r1",
          packType: "recipes",
          data: {
            title: "Greek Salad",
            cuisine: "greek",
            photo: { src: "/media/00000000-0000-4000-8000-000000000003", alt: "Greek salad" },
          },
        }}
      />,
    );
    fireEvent.error(container.querySelector("img") as HTMLImageElement);
    const cover = container.querySelector("[data-cover]");
    expect(cover?.getAttribute("data-cover")).toBe("tint");
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg.lucide-salad")).not.toBeNull();
    expect(container.querySelector(".on-photo")).toBeNull();
  });

  it("a photo that failed before hydration (no onError) is caught on mount; its credit caption goes too", () => {
    const face: CoverFace = {
      style: {},
      label: "greek",
      alt: "Greek salad",
      photo: { src: "/media/00000000-0000-4000-8000-000000000003", alt: "Greek salad" },
    };
    const complete = vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
    try {
      const { container } = render(
        <CoverBand
          face={face}
          variant="hero"
          caption={<figcaption>Photo: Jane Doe, CC BY 2.0</figcaption>}
        />,
      );
      expect(container.querySelector("[data-cover]")?.getAttribute("data-cover")).toBe("tint");
      expect(container.querySelector("img")).toBeNull();
      expect(container.querySelector("figure")).not.toBeNull();
      expect(screen.queryByText(/Photo: Jane Doe/)).toBeNull();
    } finally {
      complete.mockRestore();
    }
    // Loading normally (not complete yet): the photo and its caption show.
    const { container } = render(
      <CoverBand face={face} variant="hero" caption={<figcaption>Photo: Jane Doe, CC BY 2.0</figcaption>} />,
    );
    expect(container.querySelector("[data-cover]")?.getAttribute("data-cover")).toBe("photo");
    expect(screen.getByText("Photo: Jane Doe, CC BY 2.0")).toBeInTheDocument();
  });

  it("a photo value that does not parse (remote URL, path escape) is ignored: the tint shows", () => {
    for (const src of [
      "https://evil.test/x.jpg",
      "/recipe-photos/../x.jpg",
      "//evil.test/x.jpg",
      // A legacy bundled path (before uploads) still validates but is never drawn (spec 07 D9).
      "/recipe-photos/pad-thai.jpg",
      "/media/../x",
    ]) {
      const { container, unmount } = render(
        <CardRenderer
          now={now}
          config={recipeCard}
          data={{ id: "r1", packType: "recipes", data: { title: "Greek Salad", photo: { src, alt: "x" } } }}
        />,
      );
      expect(container.querySelector("img")).toBeNull();
      expect(container.querySelector("[data-cover]")?.getAttribute("data-cover")).toBe("tint");
      expect(container.querySelector("svg.lucide-salad")).not.toBeNull();
      unmount();
    }
  });

  it("person: avatar initials, 'role at company', facts, a near birthday before the last contact", () => {
    const { container } = render(
      <CardRenderer
        now={now}
        config={personCard}
        data={{
          id: "p1",
          packType: "relationships",
          data: {
            name: "Sarah Jenkins",
            role: "VP Engineering",
            company: "Acme Robotics",
            relationship_type: "colleague",
            location: "Lisbon, Portugal",
            birthday: "1988-12-18",
            last_contact_date: "2026-08-01",
            dietary_restrictions: ["vegetarian"],
          },
        }}
      />,
    );
    expect(container.textContent).toContain("SJ");
    // The parts are separate spans (the last stays whole when space runs out); together they read as one.
    const subtitle = screen.getByText("Acme Robotics", { exact: false }).closest("p");
    expect(subtitle).toHaveTextContent(/^VP Engineering at Acme Robotics$/);
    expect(screen.getByText("VP Engineering")).toHaveClass("truncate");
    expect(screen.getByTitle("Location").textContent).toContain("Lisbon");
    expect(screen.getByText("Birthday Dec 18")).toBeTruthy();
    expect(screen.queryByText(/Last noted/)).toBeNull();
    // Situational details (dietary needs) live on the detail page, not the card.
    expect(screen.queryByText("vegetarian")).toBeNull();
  });

  it("long silence is neutral context ('Last noted …', from the newest touchpoint); an overdue follow-up is amber", () => {
    const { unmount } = render(
      <CardRenderer
        now={now}
        config={personCard}
        data={{
          id: "p2",
          packType: "relationships",
          data: {
            name: "Elena",
            last_contact_date: "2026-03-21",
            touchpoints: [{ date: "2026-08-21", summary: "Coffee" }],
          },
        }}
      />,
    );
    const quiet = screen.getByText("Last noted 4 months ago");
    expect(quiet.closest("li")?.className).not.toContain("text-pending-foreground");
    expect(screen.queryByText(/Last spoke|catch-up/)).toBeNull();
    unmount();
    render(
      <CardRenderer
        now={now}
        config={personCard}
        data={{
          id: "p3",
          packType: "relationships",
          data: {
            name: "Dev",
            birthday: "--12-08",
            follow_ups: [
              { what: "Lend him the book", done: false },
              { what: "Send the article", due: "2026-12-04", done: false },
            ],
          },
        }}
      />,
    );
    const due = screen.getByText("Send the article · was due 2 days ago");
    expect(due.closest("li")?.className).toContain("text-pending-foreground");
  });

  it("in the viewer's zone: 'today' is their calendar day, not UTC's", () => {
    // 2026-12-07 03:00 UTC is still Dec 6 in New York: a Dec 7 birthday is tomorrow there.
    const late = new Date("2026-12-07T03:00:00Z");
    const data = { id: "p4", packType: "relationships", data: { name: "Kai", birthday: "--12-07" } };
    const { unmount } = render(<CardRenderer now={late} config={personCard} data={data} />);
    expect(screen.getByText("Birthday today")).toBeTruthy();
    unmount();
    render(<CardRenderer now={late} timeZone="America/New_York" config={personCard} data={data} />);
    expect(screen.getByText("Birthday tomorrow")).toBeTruthy();
  });

  it("a person with nothing on record has no signal line (no invented nudge); recipes keep their last resort", () => {
    const signals = (card: CardSpec, data: Record<string, unknown>) =>
      evaluateSignals(
        card.body.flatMap((el) => (el.type === "signal" ? el.rules : [])),
        { data },
        { now },
      );
    expect(signals(personCard, { name: "Tom Okafor" })).toEqual([]);
    expect(signals(recipeCard, { title: "Overnight Oats", ingredients: [{ item: "oats" }] })).toEqual([
      { text: "1 ingredient", tone: "neutral", icon: "utensils" },
    ]);
  });
});

describe("customize drawer buildOverride", () => {
  const base = relationshipsPack.view;
  const columns = (base.collection.table?.columns ?? []).map((column) => ({ column, visible: true }));
  const body = (base.collection.cards?.body ?? []).map((element) => ({ element, visible: true }));

  it("returns null when nothing differs from the pack default (caller resets)", () => {
    expect(buildOverride({ defaultLayout: base.collection.default_layout, columns, body }, base)).toBeNull();
  });

  it("only includes the sections that changed, so the rest keeps following the default", () => {
    const hidden = body.map((b, i) => (i === 0 ? { ...b, visible: false } : b));
    expect(
      buildOverride({ defaultLayout: base.collection.default_layout, columns, body: hidden }, base),
    ).toEqual({
      collection: { cards: { body: body.slice(1).map((b) => b.element) } },
    });
    expect(buildOverride({ defaultLayout: "table", columns, body }, base)).toEqual({
      collection: { default_layout: "table" },
    });
  });
});

describe("review fixes", () => {
  it("ViewIcon only renders allow-listed icons (no prototype members)", () => {
    for (const name of ["constructor", "__proto__", "toString", "hasOwnProperty", "nope"]) {
      const { container } = render(<ViewIcon name={name} />);
      expect(container.innerHTML).toBe("");
    }
    const { container } = render(<ViewIcon name="clock" />);
    expect(container.querySelector("svg")).not.toBeNull();
  });

  it("jsonEqual ignores key order and undefined-valued keys", () => {
    expect(jsonEqual({ a: 1, b: [{ x: 1, y: 2 }] }, { b: [{ y: 2, x: 1 }], a: 1 })).toBe(true);
    expect(jsonEqual({ a: 1, c: undefined }, { a: 1 })).toBe(true);
    expect(jsonEqual({ a: 1 }, { a: 2 })).toBe(false);
    expect(jsonEqual([1, 2], [2, 1])).toBe(false);
    expect(jsonEqual({ a: [1] }, { a: { 0: 1 } })).toBe(false);
  });

  // The drawer compares elements of the resolved (Zod-parsed, keys in schema order) view against
  // the raw pack literal. Every default element must still be recognised, or one Save drops it.
  it.each([
    ["recipes", recipesPack.view],
    ["relationships", relationshipsPack.view],
  ])(
    "%s: a layout-only override keeps every default card element and column recognisably equal",
    (_n, base) => {
      const { view, errors } = resolveViewConfig(base, { collection: { default_layout: "table" } });
      expect(errors).toEqual([]);
      for (const el of base.collection.cards?.body ?? []) {
        expect(view.collection.cards?.body.some((e) => jsonEqual(e, el))).toBe(true);
      }
      for (const col of base.collection.table?.columns ?? []) {
        expect(view.collection.table?.columns.some((c) => jsonEqual(c, col))).toBe(true);
      }
      const body = (base.collection.cards?.body ?? []).map((element) => ({
        element: view.collection.cards?.body.find((e) => jsonEqual(e, element)) ?? element,
        visible: true,
      }));
      const columns = (view.collection.table?.columns ?? []).map((column) => ({ column, visible: true }));
      expect(buildOverride({ defaultLayout: "table", columns, body }, base)).toEqual({
        collection: { default_layout: "table" },
      });
    },
  );
});
