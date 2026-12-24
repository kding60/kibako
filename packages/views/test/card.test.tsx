import type { CardSpec } from "@core/domain";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CardRenderer, type CardRendererProps } from "../src/card-renderer.tsx";
import type { ViewRecord } from "../src/types.ts";

const actions = { detailHref: (r: ViewRecord) => `#${r.id}` };
const Card = (props: Partial<CardRendererProps> & Pick<CardRendererProps, "data" | "config">) => (
  <CardRenderer actions={actions} now={new Date("2026-12-06T12:00:00Z")} timeZone="UTC" {...props} />
);

const card: CardSpec = {
  type: "card",
  header: {
    title: "data.title",
    subtitle: "data.cuisine",
    left: [{ type: "badge_list", field: "data.kind" }],
    right: [
      {
        type: "button",
        icon: "bookmark",
        label: "Bookmark",
        action: { type: "patch_field", field: "data.bookmarked", toggle: true },
      },
    ],
  },
  body: [
    { type: "badge_list", field: "data.tags", max: 2 },
    {
      type: "metric_row",
      metrics: [
        { label: "Prep", field: "data.prep", unit: "m" },
        { label: "Calories", field: "data.macros.calories", unit: "kcal" },
      ],
    },
    { type: "field", display: { field: "data.rating", label: "Rating", renderer: "rating" } },
  ],
  footer: {
    left: [{ type: "button", label: "Source", action: { type: "open_url", field: "data.url" } }],
  },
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
    macros: { calories: 610 },
    rating: 4,
    bookmarked: true,
    url: "https://example.com/x",
  },
};

describe("CardRenderer", () => {
  it("renders header (title link, subtitle, left/right zones), body and footer", () => {
    render(<Card data={record} config={card} />);
    const title = screen.getByRole("link", { name: "Pad Thai" });
    expect(title).toHaveAttribute("href", "#r1");
    expect(screen.getByText("thai")).toBeInTheDocument();
    expect(screen.getByText("dinner")).toBeInTheDocument();
    expect(screen.getByText("quick")).toBeInTheDocument();
    expect(screen.getByText("+1")).toBeInTheDocument();
    expect(screen.getByText("Prep").parentElement).toHaveTextContent("Prep15m");
    expect(screen.getByText("Calories").parentElement).toHaveTextContent("610kcal");
    expect(screen.getByRole("img", { name: "4 out of 5" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Source" })).toHaveAttribute(
      "rel",
      "noopener noreferrer nofollow",
    );
  });

  it("toggle buttons reflect the boolean (aria-pressed) and save the other value", async () => {
    const patchField = vi.fn().mockResolvedValue({ ok: true });
    render(<Card data={record} config={card} actions={{ ...actions, patchField }} />);
    const bookmark = screen.getByRole("button", { name: "Bookmark" });
    expect(bookmark).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(bookmark);
    await waitFor(() => expect(patchField).toHaveBeenCalledWith(record, "data.bookmarked", false));
  });

  it("without patchField its buttons are disabled; links still work", () => {
    render(<Card data={record} config={card} />);
    expect(screen.getByRole("button", { name: "Bookmark" })).toBeDisabled();
    expect(screen.getByRole("link", { name: "Source" })).toHaveAttribute("href", "https://example.com/x");
  });

  it("open_url with a javascript: value renders no link", () => {
    render(<Card data={{ ...record, data: { ...record.data, url: "javascript:alert(1)" } }} config={card} />);
    expect(screen.queryByRole("link", { name: "Source" })).not.toBeInTheDocument();
  });

  it("survives an empty record (missing fields render nothing, title falls back)", () => {
    render(<Card data={{ id: "x", type: "recipes", data: {} }} config={card} />);
    expect(screen.getByRole("link", { name: "Untitled" })).toBeInTheDocument();
    expect(screen.queryByText("Prep")).not.toBeInTheDocument();
  });

  it("escapes what a note says in static markup (the public site)", () => {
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
    type: "card",
    header: { title: "data.title" },
    body: [{ type: "excerpt", field: "data.summary", lines: 3 }],
  };

  it("shows the field as a paragraph clamped to the given number of lines", () => {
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
    type: "card",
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

  it("capitalize: false keeps a lone domain as written", () => {
    const spec = cardWith({ fields: ["data.author", "data.site"], separator: " · ", capitalize: false });
    render(<Card data={{ ...data, data: { title: "T", site: "x.com" } }} config={spec} />);
    expect(screen.getByText("x.com")).not.toHaveClass("first-letter:uppercase");
  });

  it("a separator without a leading space gets no extra gap", () => {
    render(<Card data={data} config={cardWith({ fields: ["data.author", "data.site"], separator: ", " })} />);
    expect(screen.getByText("Ada").closest("p")).toHaveTextContent(/^Ada, x\.com$/);
    expect(screen.getByText(", x.com")).not.toHaveClass("pl-[0.25em]");
  });
});
