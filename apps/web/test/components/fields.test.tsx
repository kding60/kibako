import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BadgeField } from "@/components/views/fields/badge";
import { CurrencyField } from "@/components/views/fields/currency";
import { DateField } from "@/components/views/fields/date";
import { FieldRenderer, inferRenderer } from "@/components/views/fields/field-renderer";
import { LinkField } from "@/components/views/fields/link";
import { MarkdownField } from "@/components/views/fields/markdown";
import { NumberField } from "@/components/views/fields/number";
import { RatingField } from "@/components/views/fields/rating";
import { TextField } from "@/components/views/fields/text";

const NOW = new Date("2026-12-06T12:00:00Z");

describe("text", () => {
  it("renders strings, numbers, booleans and string arrays; unit appended", () => {
    const { container, rerender } = render(<TextField value="Lisbon" display={{ unit: "city" }} />);
    expect(container).toHaveTextContent("Lisbon city");
    rerender(<TextField value={["a", "b"]} />);
    expect(container).toHaveTextContent("a, b");
    rerender(<TextField value={true} />);
    expect(container).toHaveTextContent("Yes");
  });
  it("renders nothing for missing, empty and object values", () => {
    for (const v of [undefined, null, "", "   ", { a: 1 }]) {
      const { container } = render(<TextField value={v} />);
      expect(container).toBeEmptyDOMElement();
    }
  });
});

describe("number", () => {
  it("formats to at most 2 decimals with unit", () => {
    const { container } = render(<NumberField value={1234.5678} display={{ unit: "kcal" }} />);
    expect(container).toHaveTextContent("1,234.57 kcal");
  });
  it("ignores non-numeric values", () => {
    const { container } = render(<NumberField value="abc" />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("badge", () => {
  it("renders a pill per item, humanized, with max and +N overflow", () => {
    render(<BadgeField value={["in_person", "b", "c", "d"]} max={2} />);
    expect(screen.getByText("in person")).toBeInTheDocument();
    expect(screen.getByText("b")).toBeInTheDocument();
    expect(screen.queryByText("c")).not.toBeInTheDocument();
    expect(screen.getByText("+2")).toBeInTheDocument();
  });
  it("accepts a single string and renders nothing for []", () => {
    render(<BadgeField value="colleague" />);
    expect(screen.getByText("colleague")).toBeInTheDocument();
    const { container } = render(<BadgeField value={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("currency", () => {
  it("formats with the configured ISO code (default USD)", () => {
    const { container, rerender } = render(<CurrencyField value={12.5} />);
    expect(container).toHaveTextContent("$12.50");
    rerender(<CurrencyField value={12.5} display={{ format: { currency: "EUR" } }} />);
    expect(container).toHaveTextContent("€12.50");
  });
});

describe("rating", () => {
  it("shows filled stars out of max with an accessible label", () => {
    render(<RatingField value={4} display={{ format: { max: 5 } }} />);
    expect(screen.getByRole("img", { name: "4 out of 5" })).toBeInTheDocument();
  });
  it("clamps out-of-range values", () => {
    render(<RatingField value={9} />);
    expect(screen.getByRole("img", { name: "5 out of 5" })).toBeInTheDocument();
  });
});

describe("date", () => {
  it("formats calendar dates without timezone drift", () => {
    const { container } = render(
      <DateField value="2026-11-20" display={{ format: { dateStyle: "medium" } }} />,
    );
    expect(container).toHaveTextContent("Nov 20, 2026");
    expect(container.querySelector("time")).toHaveAttribute("dateTime", "2026-11-20");
  });
  it("relative style with absolute tooltip", () => {
    const { container } = render(
      <DateField value="2026-11-29" display={{ format: { dateStyle: "relative" } }} now={NOW} />,
    );
    expect(container).toHaveTextContent("last week");
    expect(container.querySelector("time")).toHaveAttribute("title", "November 29, 2026");
  });
  it("month-day birthdays (--MM-DD) render without a year", () => {
    const { container } = render(<DateField value="--09-30" />);
    expect(container).toHaveTextContent("Sep 30");
  });
  it("unparseable strings fall back to text, missing renders nothing", () => {
    const { container, rerender } = render(<DateField value="sometime" />);
    expect(container).toHaveTextContent("sometime");
    rerender(<DateField value={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("link (XSS)", () => {
  it("renders http(s) as an external anchor with safe rel", () => {
    render(<LinkField value="https://example.com/recipes/pad-thai" />);
    const a = screen.getByRole("link");
    expect(a).toHaveAttribute("href", "https://example.com/recipes/pad-thai");
    expect(a).toHaveAttribute("rel", "noopener noreferrer nofollow");
    expect(a).toHaveAttribute("target", "_blank");
  });
  it("allows mailto", () => {
    render(<LinkField value="mailto:sarah@example.com" />);
    expect(screen.getByRole("link")).toHaveAttribute("href", "mailto:sarah@example.com");
  });
  it.each([
    "javascript:alert(1)",
    "JAVASCRIPT:alert(1)",
    " javascript:alert(1)",
    "java\tscript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox",
    "//evil.example.com",
    "/relative/path",
  ])("renders %j inert, as text", (value) => {
    const { container } = render(<LinkField value={value} />);
    expect(container.querySelector("a")).toBeNull();
    expect(container.textContent?.replace(/\s/g, "")).toContain(value.replace(/\s/g, "").slice(0, 8));
  });
});

describe("markdown (XSS)", () => {
  it("renders markdown formatting", () => {
    const { container } = render(
      <MarkdownField value={"Prefers **async** communication.\n\n- one\n- two"} />,
    );
    expect(container.querySelector("strong")).toHaveTextContent("async");
    expect(container.querySelectorAll("li")).toHaveLength(2);
  });
  it("never creates script elements or event-handler attributes from raw HTML", () => {
    const evil =
      'Hello <script>window.__pwned = true</script> <img src=x onerror="window.__pwned=true"> <b onclick="x()">bold</b>';
    const { container } = render(<MarkdownField value={evil} />);
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("[onerror],[onclick]")).toBeNull();
    expect((window as unknown as { __pwned?: boolean }).__pwned).toBeUndefined();
    expect(container).toHaveTextContent("Hello");
  });
  it("javascript: markdown links are inert; http links get safe rel", () => {
    const { container } = render(
      <MarkdownField value={"[bad](javascript:alert(1)) and [good](https://example.com)"} />,
    );
    const links = container.querySelectorAll("a");
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute("href", "https://example.com/");
    expect(links[0]).toHaveAttribute("rel", "noopener noreferrer nofollow");
    expect(container).toHaveTextContent("bad");
  });
  it("images render as alt text (no remote loads)", () => {
    const { container } = render(<MarkdownField value={"![a photo](https://tracker.example/p.gif)"} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container).toHaveTextContent("a photo");
  });
});

describe("FieldRenderer", () => {
  it("dispatches on the configured renderer", () => {
    render(<FieldRenderer value={3} renderer="rating" />);
    expect(screen.getByRole("img", { name: "3 out of 5" })).toBeInTheDocument();
  });
  it("infers from the value type when no renderer is configured", () => {
    expect(inferRenderer(1)).toBe("number");
    expect(inferRenderer(["a"])).toBe("badge");
    expect(inferRenderer("x")).toBe("text");
    render(<FieldRenderer value={["vegan"]} />);
    expect(screen.getByText("vegan")).toBeInTheDocument();
  });
  it("never throws for odd values with any renderer", () => {
    const renderers = ["text", "number", "badge", "currency", "rating", "date", "markdown", "link"] as const;
    const values = [undefined, null, {}, [], [{}], Number.NaN, "x", 0, true];
    for (const r of renderers)
      for (const v of values) expect(() => render(<FieldRenderer value={v} renderer={r} />)).not.toThrow();
  });
});
