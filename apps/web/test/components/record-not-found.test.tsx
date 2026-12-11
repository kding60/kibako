import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RecordNotFoundMessage } from "@/components/app/record-not-found";

describe("RecordNotFoundMessage (server-rendered 404 for /records/[id])", () => {
  it("renders visible text and a plain Inbox link in static HTML", () => {
    const html = renderToStaticMarkup(<RecordNotFoundMessage />);
    expect(html).toContain("This record isn’t here");
    expect(html).toMatch(/<a [^>]*href="\/suggestions"[^>]*>Review suggestions<\/a>/);
  });

  it("links straight to the pending create when the id is still waiting in the Inbox", () => {
    const html = renderToStaticMarkup(<RecordNotFoundMessage pendingChangeId="p-1 x" />);
    expect(html).toContain("waiting for your approval");
    expect(html).toContain('href="/suggestions?item=p-1%20x"');
  });
});
