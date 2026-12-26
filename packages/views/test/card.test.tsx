import type { CardSpec } from "@core/vault/view";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CardRenderer, type CardRendererProps } from "../src/card-renderer.tsx";
import { ViewHostContext } from "../src/host.ts";
import type { ViewRecord } from "../src/types.ts";

const actions = { detailHref: (r: ViewRecord) => `#${r.id}` };
const Card = (props: Partial<CardRendererProps> & Pick<CardRendererProps, "data" | "config">) => (
  <CardRenderer actions={actions} now={new Date("2026-12-06T12:00:00Z")} timeZone="UTC" {...props} />
);

const card: CardSpec = {
  header: {
    title: "data.title",
    subtitle: "data.cuisine",
    left: [{ type: "badge_list", field: "data.kind" }],
    right: [
      {
        type: "toggle",
        field: "data.bookmarked",
        icon: "bookmark",
        label: "Bookmark",
      },
    ],
  },
  body: [
    { type: "badge_list", field: "data.tags", max: 2 },
    {
      type: "facts",
      items: [
        { label: "Total time", field: ["data.prep", "data.cook"], renderer: "duration" },
        { label: "Calories", field: "data.calories", renderer: "number", unit: "kcal" },
        { label: "Rating", field: "data.rating", renderer: "rating", max: 5 },
      ],
    },
  ],
};

const record: ViewRecord = {
  id: "r1",
  type: "recipes",
  title: "Pad Thai",
  data: {
    title: "Pad Thai",
    cuisine: "thai",
    kind: "dinner",
    tags: ["quick", "noodles", "weeknight"],
    prep: 15,
    cook: 10,
    calories: 610,
    rating: 4,
    bookmarked: true,
  },
};

describe("CardRenderer", () => {
  it("renders header (title link, subtitle, left/right zones) and body", () => {
    render(<Card data={record} config={card} />);
    const title = screen.getByRole("link", { name: "Pad Thai" });
    expect(title).toHaveAttribute("href", "#r1");
    expect(screen.getByText("thai")).toBeInTheDocument();
    expect(screen.getByText("dinner")).toBeInTheDocument();
    expect(screen.getByText("quick")).toBeInTheDocument();
    expect(screen.getByText("+1")).toBeInTheDocument();
    expect(screen.getByTitle("Total time")).toHaveTextContent("25 min");
    expect(screen.getByTitle("Calories")).toHaveTextContent("610 kcal");
    expect(screen.getByRole("img", { name: "4 out of 5" })).toBeInTheDocument();
  });

  it("toggle buttons reflect the boolean (aria-pressed) and save the other value", async () => {
    const patchField = vi.fn().mockResolvedValue({ ok: true });
    render(<Card data={record} config={card} actions={{ ...actions, patchField }} />);
    const bookmark = screen.getByRole("button", { name: "Bookmark" });
    expect(bookmark).toHaveAttribute("aria-pressed", "true");
    // Out of sight until pointed at, while it is not set (views.css).
    expect(bookmark).toHaveAttribute("data-on-hover");
    fireEvent.click(bookmark);
    await waitFor(() => expect(patchField).toHaveBeenCalledWith(record, "data.bookmarked", false));
  });

  it("without patchField its toggles are disabled", () => {
    render(<Card data={record} config={card} />);
    expect(screen.getByRole("button", { name: "Bookmark" })).toBeDisabled();
  });

  it("survives an empty record (missing fields render nothing, title falls back)", () => {
    render(<Card data={{ id: "x", type: "recipes", data: {} }} config={card} />);
    expect(screen.getByRole("link", { name: "Untitled" })).toBeInTheDocument();
    expect(screen.queryByTitle("Total time")).not.toBeInTheDocument();
  });

  it("escapes what a note says", () => {
    const html = renderToStaticMarkup(
      <Card
        data={{ ...record, data: { ...record.data, title: "<script>alert(1)</script>" } }}
        config={card}
      />,
    );
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
  });
});

describe("excerpt element", () => {
  const spec: CardSpec = {
    header: { title: "data.title" },
    body: [{ type: "excerpt", field: "data.summary" }],
  };

  it("shows the field as a paragraph clamped to three lines", () => {
    render(
      <Card
        data={{ id: "a", type: "articles", data: { title: "T", summary: "The gist of it." } }}
        config={spec}
      />,
    );
    const p = screen.getByText("The gist of it.");
    expect(p.tagName).toBe("P");
    expect(p).toHaveClass("line-clamp-3");
  });

  it("shows the words the host makes of the prose, and nothing when there are none", () => {
    const data = { id: "a", type: "articles", data: { title: "T", summary: "**The** gist" } };
    const shown = (words: (prose: string) => string) =>
      render(
        <ViewHostContext.Provider value={{ Markdown: () => null, words, notify: () => {} }}>
          <Card data={data} config={spec} />
        </ViewHostContext.Provider>,
      ).container.querySelector("p.line-clamp-3");
    expect(shown((prose) => prose.replaceAll("*", ""))).toHaveTextContent("The gist");
    expect(shown(() => "")).toBeNull();
  });

  it("renders nothing for a missing, blank or non-string value", () => {
    for (const summary of [undefined, "  ", 42]) {
      const { container } = render(
        <Card data={{ id: "a", type: "articles", data: { title: "T", summary } }} config={spec} />,
      );
      expect(container.querySelector("p.line-clamp-3")).toBeNull();
    }
  });
});

describe("subtitle parts", () => {
  const cardWith = (subtitle: CardSpec["header"]["subtitle"]): CardSpec => ({
    header: { title: "data.title", subtitle },
    body: [],
  });
  const data = { id: "a", type: "articles", data: { title: "T", author: "Ada", site: "x.com" } };

  it("reads as one line, keeps the last part whole and capitalises by default", () => {
    render(
      <Card data={data} config={cardWith({ fields: ["data.author", "data.site"], separator: " · " })} />,
    );
    const p = screen.getByText("Ada").closest("p");
    expect(p).toHaveTextContent(/^Ada · x\.com$/);
    expect(screen.getByText("Ada")).toHaveClass("first-letter:uppercase");
    expect(screen.getByText("· x.com")).toHaveClass("shrink-0", "pl-[0.25em]");
  });

  it("a separator without a leading space gets no extra gap", () => {
    render(<Card data={data} config={cardWith({ fields: ["data.author", "data.site"], separator: ", " })} />);
    expect(screen.getByText("Ada").closest("p")).toHaveTextContent(/^Ada, x\.com$/);
    expect(screen.getByText(", x.com")).not.toHaveClass("pl-[0.25em]");
  });
});
