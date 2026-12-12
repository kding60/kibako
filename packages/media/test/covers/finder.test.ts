import { describe, expect, it } from "vitest";
import { createCoverFinder, openLibraryCandidates, searchUrl, tvmazeCandidates } from "../../src/index.ts";

describe("cover finder adapters", () => {
  it("reads Open Library docs with a cover, and links the work page", () => {
    const body = {
      docs: [
        {
          key: "/works/OL20898797W",
          title: "Piranesi",
          author_name: ["Susanna Clarke"],
          first_publish_year: 2020,
          cover_i: 10519304,
        },
        { key: "/works/OL1W", title: "No cover" },
        { key: "javascript:alert(1)", title: "Bad", cover_i: 5 },
      ],
    };
    expect(openLibraryCandidates(body)).toEqual([
      {
        title: "Piranesi",
        year: 2020,
        creators: ["Susanna Clarke"],
        imageUrl: "https://covers.openlibrary.org/b/id/10519304-M.jpg",
        largeImageUrl: "https://covers.openlibrary.org/b/id/10519304-L.jpg",
        sourceUrl: "https://openlibrary.org/works/OL20898797W",
      },
    ]);
    expect(openLibraryCandidates("nonsense")).toEqual([]);
  });

  it("reads TVmaze shows with an image on its image host, over https", () => {
    const body = [
      {
        score: 1.4,
        show: {
          name: "The Bear",
          premiered: "2022-06-23",
          url: "https://www.tvmaze.com/shows/61063/the-bear",
          image: {
            medium: "http://static.tvmaze.com/uploads/images/medium_portrait/1/1.jpg",
            original: "https://static.tvmaze.com/uploads/images/original_untouched/1/1.jpg",
          },
        },
      },
      {
        show: {
          name: "Elsewhere",
          url: "https://www.tvmaze.com/shows/2",
          image: { medium: "https://evil.example/x.jpg" },
        },
      },
    ];
    expect(tvmazeCandidates(body)).toEqual([
      {
        title: "The Bear",
        year: 2022,
        imageUrl: "https://static.tvmaze.com/uploads/images/medium_portrait/1/1.jpg",
        largeImageUrl: "https://static.tvmaze.com/uploads/images/original_untouched/1/1.jpg",
        sourceUrl: "https://www.tvmaze.com/shows/61063/the-bear",
      },
    ]);
  });

  it("asks only the providers' fixed API hosts", () => {
    expect(searchUrl({ provider: "openlibrary", title: "Piranesi", creator: "Susanna Clarke" })).toBe(
      "https://openlibrary.org/search.json?title=Piranesi&author=Susanna+Clarke&fields=key%2Ctitle%2Cauthor_name%2Cfirst_publish_year%2Ccover_i&limit=10",
    );
    expect(searchUrl({ provider: "tvmaze", title: "The Bear" })).toBe(
      "https://api.tvmaze.com/search/shows?q=The+Bear",
    );
  });

  it("runs one request at a time per provider, and a failure does not block the next", async () => {
    const order: string[] = [];
    let n = 0;
    const finder = createCoverFinder({
      sleep: async () => undefined,
      fetch: async (url) => {
        const i = ++n;
        order.push(`start ${i}`);
        await new Promise((r) => setTimeout(r, 5));
        order.push(`end ${i}`);
        if (i === 1) return new Response("oops", { status: 500 });
        return new Response(JSON.stringify(url.includes("tvmaze") ? [] : { docs: [] }), { status: 200 });
      },
    });
    const a = finder.search({ provider: "openlibrary", title: "A" });
    const b = finder.search({ provider: "openlibrary", title: "B" });
    await expect(a).rejects.toThrow();
    await expect(b).resolves.toEqual([]);
    expect(order).toEqual(["start 1", "end 1", "start 2", "end 2"]);
  });
});

describe("cover finder limits", () => {
  it("refuses a non-2xx answer and a body over 1 MB, and never waits behind more than 30 lookups", async () => {
    const big = JSON.stringify({ docs: [], pad: "x".repeat(1_100_000) });
    let status = 503;
    const finder = createCoverFinder({
      sleep: async () => undefined,
      fetch: async () =>
        status === 503 ? new Response("down", { status }) : new Response(big, { status: 200 }),
    });
    await expect(finder.search({ provider: "openlibrary", title: "A" })).rejects.toThrow(/HTTP 503/);
    status = 200;
    await expect(finder.search({ provider: "openlibrary", title: "A" })).rejects.toThrow(/too large/);

    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const slow = createCoverFinder({
      sleep: async () => undefined,
      fetch: async () => {
        await gate;
        return new Response(JSON.stringify([]), { status: 200 });
      },
    });
    const queued = Array.from({ length: 30 }, () => slow.search({ provider: "tvmaze", title: "X" }));
    await expect(slow.search({ provider: "tvmaze", title: "X" })).rejects.toThrow(/too many waiting/);
    // Another provider has its own line.
    const other = slow.search({ provider: "openlibrary", title: "X" });
    release();
    await Promise.all([...queued, other.catch(() => undefined)]);
  });
});
