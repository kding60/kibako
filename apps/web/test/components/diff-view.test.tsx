import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DiffView } from "@/components/app/diff-view";

const afterValues = (container: HTMLElement) =>
  Array.from(container.querySelectorAll("dd span.whitespace-pre-wrap")).map((e) =>
    e.textContent?.replace("After: ", ""),
  );

describe("DiffView values", () => {
  it("shows lists of flat objects one per line as Label: value, sentences one per line, tags inline", () => {
    const { container } = render(
      <DiffView
        diff={[
          {
            path: "/ingredients",
            before: null,
            after: [
              { item: "rice noodles", quantity: 200, unit: "g" },
              { item: "lime", note: "to serve" },
            ],
          },
          { path: "/instructions", before: null, after: ["Soak the noodles.", "Serve."] },
          { path: "/tags", before: null, after: ["thai", "quick"] },
          { path: "/macros", before: null, after: { calories: 610, protein_g: 24 } },
          { path: "/deep", before: null, after: { a: { b: 1 } } },
        ]}
      />,
    );
    expect(afterValues(container)).toEqual([
      "Item: rice noodles, Quantity: 200, Unit: g\nItem: lime, Note: to serve",
      "Soak the noodles.\nServe.",
      "Thai, Quick",
      "Calories: 610, Protein (g): 24",
      '{\n "a": {\n  "b": 1\n }\n}',
    ]);
  });

  it("shows stored keywords the way chips do, and leaves prose, units and links alone", () => {
    const { container } = render(
      <DiffView
        variant="new"
        diff={[
          { path: "/relationship_type", before: null, after: "friend" },
          { path: "/channel", before: null, after: "in_person" },
          { path: "/source_url", before: null, after: "https://example.com/a" },
          { path: "/summary", before: null, after: "lost badly at Wingspan." },
          { path: "/tags", before: null, after: ["quick", "fish"] },
          { path: "/ingredients", before: null, after: [{ item: "white miso", quantity: 2, unit: "tbsp" }] },
        ]}
      />,
    );
    const text = container.textContent ?? "";
    for (const shown of ["Friend", "In person", "https://example.com/a", "lost badly at Wingspan."]) {
      expect(text).toContain(shown);
    }
    // Short label lists are chips (capitalised by CSS); table cells keep units as written.
    expect([...container.querySelectorAll("dd .inline-flex > span")].map((e) => e.textContent)).toEqual([
      "quick",
      "fish",
    ]);
    expect([...container.querySelectorAll("td")].map((e) => e.textContent)).toEqual([
      "white miso",
      "2",
      "tbsp",
    ]);
  });

  it("shows a photo as what it shows and its credit, never as JSON or a path", () => {
    const photo = {
      src: "/recipe-photos/pad-thai.jpg",
      alt: "Pad thai with lime",
      credit: {
        author: "Jane Doe",
        license: "CC BY 2.0",
        source_url: "https://commons.wikimedia.org/wiki/File:X.jpg",
      },
    };
    const { container } = render(<DiffView diff={[{ path: "/photo", before: null, after: photo }]} />);
    expect(afterValues(container)).toEqual(["Pad thai with lime (photo: Jane Doe, CC BY 2.0)"]);
    expect(container.textContent).not.toContain("recipe-photos");
  });

  it("renders hostile strings as text", () => {
    const { container } = render(
      <DiffView diff={[{ path: "/name", before: null, after: '<img src=x onerror="alert(1)">' }]} />,
    );
    expect(container.querySelector("img")).toBeNull();
  });

  it("prints values of a new record plainly and highlights only real changes", () => {
    const { container } = render(
      <DiffView variant="new" diff={[{ path: "/name", before: null, after: "Jamie Chen" }]} />,
    );
    const value = container.querySelector("dd span.whitespace-pre-wrap");
    expect(value?.textContent).toBe("After: Jamie Chen");
    expect(value?.className).not.toContain("bg-primary");
    const changed = render(<DiffView diff={[{ path: "/role", before: "CTO", after: "CPO" }]} />).container;
    expect(changed.querySelectorAll("dd span.whitespace-pre-wrap")[1]?.className).toContain("bg-primary");
  });

  it("a new record follows the given field order, formats dates and tabulates object lists", () => {
    const { container } = render(
      <DiffView
        variant="new"
        order={["name", "relationship_type", "birthday", "last_contact_date", "touchpoints"]}
        diff={[
          { path: "/birthday", before: null, after: "--03-07" },
          { path: "/last_contact_date", before: null, after: "2026-07-30" },
          { path: "/name", before: null, after: "Jamie Chen" },
          {
            path: "/touchpoints",
            before: null,
            after: [{ date: "2026-07-30", channel: "in_person", summary: "Board game night." }],
          },
          { path: "/zzz_unknown", before: null, after: "kept last" },
        ]}
      />,
    );
    expect(Array.from(container.querySelectorAll("dt")).map((e) => e.textContent)).toEqual([
      "Name",
      "Birthday",
      "Last contact date",
      "Touchpoints",
      "Zzz unknown",
    ]);
    const text = container.textContent ?? "";
    expect(text).toContain("Mar 7");
    expect(text).toContain("Jul 30, 2026");
    expect(text).not.toContain("2026-07-30");
    expect(Array.from(container.querySelectorAll("th")).map((e) => e.textContent)).toEqual([
      "Date",
      "Channel",
      "Summary",
    ]);
    expect(Array.from(container.querySelectorAll("td")).map((e) => e.textContent)).toEqual([
      "Jul 30, 2026",
      "in person",
      "Board game night.",
    ]);
  });
});

describe("DiffView: text that only grew", () => {
  it("shows the kept text quietly and only the new part as added, without striking anything", () => {
    const { container, getByText } = render(
      <DiffView
        diff={[
          {
            path: "/thoughts",
            before: "Halfway. Loving it.",
            after: "Halfway. Loving it.\n\nFinished it on the flight home.",
          },
        ]}
      />,
    );
    expect(container.querySelector(".line-through")).toBeNull();
    expect(getByText("Finished it on the flight home.")).toBeTruthy();
    expect(container.textContent).toContain("Kept: Halfway. Loving it.");
    expect(container.textContent).toContain("Added: Finished it on the flight home.");
  });

  it("a rewrite is still shown as before → after", () => {
    const { container } = render(
      <DiffView diff={[{ path: "/thoughts", before: "Loved it.", after: "Hated it." }]} />,
    );
    expect(container.querySelector(".line-through")?.textContent).toContain("Loved it.");
  });
});
