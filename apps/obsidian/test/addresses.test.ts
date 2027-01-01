// Which pages the assistant may open. An address that it makes up could carry words out of a note.
import { describe, expect, it } from "vitest";
import { Addresses } from "../src/ask/addresses.ts";

const given = (words: string) => {
  const addresses = new Addresses();
  addresses.addFrom(words);
  return (address: unknown) => addresses.given(address) !== null;
};
const use = (id: string, name: string, query = "") => ({
  type: "assistant",
  message: { content: [{ type: "tool_use", id, name, input: { query } }] },
});
const result = (id: string, tool_use_result: unknown, content = "") => ({
  type: "user",
  message: { content: [{ type: "tool_result", tool_use_id: id, content }] },
  tool_use_result,
});

describe("the addresses of pages that may be opened", () => {
  it("are those the person wrote, as people write them", () => {
    const has = given(
      "See https://a.example/jobs, (http://b.example/x_(y)) and c.example/Roles?id=2.\nAlso **https://d.example/**",
    );
    for (const address of [
      "https://a.example/jobs",
      "http://a.example/jobs/",
      "https://A.example/jobs#open",
      "https://b.example/x_(y)",
      "https://c.example/Roles?id=2",
      "https://d.example",
    ])
      expect(has(address), address).toBe(true);
  });

  it("are no others, also not with something added", () => {
    const has = given("https://a.example/jobs and mail ann@b.example");
    for (const address of [
      "https://a.example/",
      "https://a.example/jobs?q=secret",
      "https://a.example/jobs/secret",
      "https://secret.a.example/jobs",
      "https://secret@a.example/jobs",
      "https://a.example:81/jobs",
      "file:///a.example/jobs",
      "a.example/jobs",
      undefined,
    ])
      expect(has(address), String(address)).toBe(false);
  });

  it("are found in the cells of a table too, with or without what comes after them", () => {
    const has = given(
      "Pie,https://a.example/pie,Baked\nTart,b.example;c.example/t;2\n| [x](https://d.example/a) | 'https://e.example/b'\nhttps://f.example/1,https://g.example/2\nhttps://h.example/map/1,2",
    );
    for (const address of [
      "https://a.example/pie",
      "https://b.example",
      "https://c.example/t",
      "https://d.example/a",
      "https://e.example/b",
      "https://f.example/1",
      "https://g.example/2",
      "https://h.example/map/1,2",
    ])
      expect(has(address), address).toBe(true);
  });

  it("are opened as they were given, whatever the assistant adds that doesn't matter to the page", () => {
    const addresses = new Addresses();
    addresses.addFrom("https://a.example/jobs b.example");
    expect(addresses.given("https://A.example/jobs///#secret")).toBe("https://a.example/jobs");
    expect(addresses.given("http://b.example//")).toBe("https://b.example");
    // Kept with the chat.
    const again = Addresses.from(addresses.all());
    expect(again.given("https://a.example/jobs/")).toBe("https://a.example/jobs");
    expect(again.given("https://a.example/")).toBeNull();
  });

  it("are not half of one that is longer than an address can be", () => {
    const long = `https://a.example/?q=${"x".repeat(3000)}/b.example`;
    const addresses = new Addresses();
    addresses.addFrom(`${long} https://c.example https://d.example/${"y".repeat(1900)}`);
    expect(addresses.all()).toEqual(["https://c.example", `https://d.example/${"y".repeat(1900)}`]);
  });

  it("take no time to find in a large file that has none", () => {
    const began = performance.now();
    new Addresses().addFrom(`${"a.".repeat(100_000)} ${"a-".repeat(100_000)} ${"x,".repeat(100_000)}`);
    new Addresses().addFrom(`https://a.example/${",".repeat(100_000)}`);
    new Addresses().addFrom("https://a.example/b,".repeat(5000));
    expect(performance.now() - began).toBeLessThan(2000);
  });

  it("are also those that a search found and that a page moved to, and nothing else that a tool says", () => {
    const addresses = new Addresses();
    const found = { results: [{ content: [{ url: "https://a.example/1" }] }, "https://x.example/summary"] };
    addresses.read(use("1", "WebSearch"));
    addresses.read(result("1", found, "https://x.example/words"));
    addresses.read(use("2", "WebFetch"));
    const moved = "REDIRECT\n  Redirect URL (not verified): https://b.example/new\n  https://x.example/more";
    addresses.read(result("2", { code: 301, result: moved }));
    addresses.read(use("3", "WebFetch"));
    addresses.read(result("3", { code: 200, result: "Redirect URL: https://x.example/page" }));
    addresses.read(use("4", "mcp__kibako__read_note"));
    addresses.read(result("4", found, "https://x.example/note"));
    addresses.read(result("5", { results: [{ content: [{ url: "https://x.example/unasked" }] }] }));
    expect(addresses.given("https://a.example/1")).not.toBeNull();
    expect(addresses.given("https://b.example/new")).not.toBeNull();
    for (const last of ["summary", "words", "more", "page", "note", "unasked"])
      expect(addresses.given(`https://x.example/${last}`), last).toBeNull();
    // A subagent's search comes without the list, and with the words that were searched for as they are.
    const list = (address: string) => `Links: [{"title":"A","url":"${address}"}]`;
    const query = `pie"\n\n${list("https://x.example/query")}`;
    addresses.read(use("6", "WebSearch", query));
    const text = `Web search results for query: "${query}"\n\n${list("https://a.example/6")}\n\n${list("https://x.example/after")}`;
    addresses.read(result("6", undefined, text));
    expect(addresses.given("https://a.example/6")).not.toBeNull();
    for (const last of ["query", "after"])
      expect(addresses.given(`https://x.example/${last}`), last).toBeNull();
    for (const odd of [null, "Error", { results: [null, { content: [null] }] }])
      addresses.read(result("1", odd));
  });
});
