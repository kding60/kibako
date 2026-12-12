import type { CardSpec } from "@core/domain";
import { recipesPack, relationshipsPack } from "@core/packs";
import { fireEvent, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CardRenderer } from "@/components/views/card-renderer";
import type { ViewRecord } from "@/components/views/types";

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
    right: [
      { type: "button", label: "Open", action: { type: "open_detail" } },
      { type: "button", label: "Ask", action: { type: "trigger_mcp_prompt", prompt: "Plan {{title}}" } },
    ],
  },
};

const record: ViewRecord = {
  id: "r1",
  packType: "recipes",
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
    render(<CardRenderer data={record} config={card} />);
    const title = screen.getByRole("link", { name: "Pad Thai" });
    expect(title).toHaveAttribute("href", "/records/r1");
    expect(screen.getByText("thai")).toBeInTheDocument();
    expect(screen.getByText("dinner")).toBeInTheDocument();
    expect(screen.getByText("quick")).toBeInTheDocument();
    expect(screen.getByText("+1")).toBeInTheDocument();
    expect(screen.getByText("Prep").parentElement).toHaveTextContent("Prep15m");
    expect(screen.getByText("Calories").parentElement).toHaveTextContent("610kcal");
    expect(screen.getByRole("img", { name: "4 out of 5" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open" })).toHaveAttribute("href", "/records/r1");
    expect(screen.getByRole("link", { name: "Source" })).toHaveAttribute(
      "rel",
      "noopener noreferrer nofollow",
    );
  });

  it("toggle buttons reflect the boolean (aria-pressed) and call onAction", () => {
    const onAction = vi.fn();
    render(<CardRenderer data={record} config={card} actions={{ onAction }} />);
    const bookmark = screen.getByRole("button", { name: "Bookmark" });
    expect(bookmark).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(bookmark);
    expect(onAction).toHaveBeenCalledWith(
      card.header.right?.[0] && { type: "patch_field", field: "data.bookmarked", toggle: true },
      record,
    );
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(onAction).toHaveBeenCalledTimes(2);
  });

  it("is static without actions: JS-only buttons are disabled, links still work", () => {
    render(<CardRenderer data={record} config={card} />);
    expect(screen.getByRole("button", { name: "Bookmark" })).toBeDisabled();
    expect(screen.getByRole("link", { name: "Open" })).toBeEnabled();
  });

  it("uses a custom detailHref", () => {
    render(
      <CardRenderer
        data={record}
        config={card}
        actions={{ detailHref: (r) => `https://app.test/records/${r.id}` }}
      />,
    );
    expect(screen.getByRole("link", { name: "Open" })).toHaveAttribute("href", "https://app.test/records/r1");
  });

  it("open_url with a javascript: value renders no link", () => {
    render(
      <CardRenderer
        data={{ ...record, data: { ...record.data, url: "javascript:alert(1)" } }}
        config={card}
      />,
    );
    expect(screen.queryByRole("link", { name: "Source" })).not.toBeInTheDocument();
  });

  it("survives an empty record (missing fields render nothing, title falls back)", () => {
    render(<CardRenderer data={{ id: "x", packType: "recipes", data: {} }} config={card} />);
    expect(screen.getByRole("link", { name: "Untitled" })).toBeInTheDocument();
    expect(screen.queryByText("Prep")).not.toBeInTheDocument();
  });

  it("renders with renderToStaticMarkup (MCP preview path) and escapes data", () => {
    const html = renderToStaticMarkup(
      <CardRenderer
        data={{ ...record, data: { ...record.data, title: "<script>alert(1)</script>" } }}
        config={card}
        actions={{ detailHref: (r) => `https://app.test/records/${r.id}` }}
      />,
    );
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
    expect(html).toContain('href="https://app.test/records/r1"');
  });

  it("renders both packs' card specs", () => {
    for (const pack of [relationshipsPack, recipesPack]) {
      const spec = pack.view.collection.cards;
      expect(spec).toBeDefined();
      if (spec)
        expect(() =>
          render(<CardRenderer data={{ id: "a", packType: pack.type, data: {} }} config={spec} />),
        ).not.toThrow();
    }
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
      <CardRenderer
        data={{ id: "a", packType: "articles", data: { title: "T", summary: "The gist of it." } }}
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
        <CardRenderer
          data={{ id: "a", packType: "articles", data: { title: "T", summary } }}
          config={spec}
        />,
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
  const data = { id: "a", packType: "articles", data: { title: "T", author: "Ada", site: "x.com" } };

  it("reads as one line, keeps the last part whole and capitalises by default", () => {
    render(
      <CardRenderer
        data={data}
        config={cardWith({ fields: ["data.author", "data.site"], separator: " · " })}
      />,
    );
    const p = screen.getByText("Ada").closest("p");
    expect(p).toHaveTextContent(/^Ada · x\.com$/);
    expect(screen.getByText("Ada")).toHaveClass("first-letter:uppercase");
    expect(screen.getByText("· x.com")).toHaveClass("shrink-0", "pl-[0.25em]");
  });

  it("capitalize: false keeps a lone domain as written", () => {
    const spec = cardWith({ fields: ["data.author", "data.site"], separator: " · ", capitalize: false });
    render(<CardRenderer data={{ ...data, data: { title: "T", site: "x.com" } }} config={spec} />);
    expect(screen.getByText("x.com")).not.toHaveClass("first-letter:uppercase");
  });

  it("a separator without a leading space gets no extra gap", () => {
    render(
      <CardRenderer
        data={data}
        config={cardWith({ fields: ["data.author", "data.site"], separator: ", " })}
      />,
    );
    expect(screen.getByText("Ada").closest("p")).toHaveTextContent(/^Ada, x\.com$/);
    expect(screen.getByText(", x.com")).not.toHaveClass("pl-[0.25em]");
  });
});

describe("catalogue cover (Shelf books and shows)", () => {
  const shelfCard: CardSpec = { type: "card", header: { title: "data.title" }, body: [] };
  const record: ViewRecord = {
    id: "r1",
    packType: "shelf",
    data: { title: "Piranesi" },
    coverImage: "https://covers.openlibrary.org/b/id/1-M.jpg",
  };

  it("loads the provider's image straight from it: lazy, no referrer, decorative beside the title", () => {
    const html = renderToStaticMarkup(<CardRenderer data={record} config={shelfCard} />);
    expect(html).toContain('src="https://covers.openlibrary.org/b/id/1-M.jpg"');
    expect(html).toContain('referrerPolicy="no-referrer"');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('alt=""');
  });

  it("shows nothing without a cover, and never beside a photo band", () => {
    expect(
      renderToStaticMarkup(<CardRenderer data={{ ...record, coverImage: undefined }} config={shelfCard} />),
    ).not.toContain("<img");
    const banded = recipesPack.view.collection.cards as CardSpec;
    expect(renderToStaticMarkup(<CardRenderer data={record} config={banded} />)).not.toContain(
      "covers.openlibrary.org",
    );
  });
});
