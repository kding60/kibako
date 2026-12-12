import { collectionFilterSchema } from "@core/domain";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CollectionFilterLinks, filterKey, pickFilterValue } from "@/components/app/collection-filter";

const filter = {
  field: "data.kind",
  label: "Kind",
  options: [
    { value: "book", label: "Books" },
    { value: "film", label: "Films" },
  ],
};

describe("collection filter", () => {
  it("links All and each option, keeping layout and search, and marks the current one", () => {
    render(
      <CollectionFilterLinks
        basePath="/packs/shelf"
        filter={filter}
        current="book"
        layout="table"
        query="sam"
      />,
    );
    const nav = screen.getByRole("navigation", { name: "Kind" });
    expect(nav).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "All" })).toHaveAttribute(
      "href",
      "/packs/shelf?layout=table&q=sam",
    );
    expect(screen.getByRole("link", { name: "Films" })).toHaveAttribute(
      "href",
      "/packs/shelf?layout=table&q=sam&kind=film",
    );
    expect(screen.getByRole("link", { name: "Books" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "All" })).not.toHaveAttribute("aria-current");
  });

  it("accepts only the filter's own values, and only top-level fields", () => {
    expect(filterKey(filter)).toBe("kind");
    expect(pickFilterValue(filter, "film")).toBe("film");
    expect(pickFilterValue(filter, "podcast")).toBeUndefined();
    expect(pickFilterValue(undefined, "film")).toBeUndefined();
    expect(collectionFilterSchema.safeParse({ ...filter, field: "data.a.b" }).success).toBe(false);
  });
});
