// The parse5 adapter + the domain's extraction rules on real markup (spec 08 §5, L10).
import { extractPreview } from "@core/domain";
import { describe, expect, it } from "vitest";
import { Parse5MetaReader } from "../../src/index.ts";

const reader = new Parse5MetaReader();
const PAGE = "https://www.example-kitchen.test/recipes/shakshuka";

describe("Parse5MetaReader", () => {
  it("collects title, metas (property/name/itemprop), base and JSON-LD; decodes entities in attributes", () => {
    const raw = reader.read(`<!doctype html><html><head>
      <title>Shakshuka &amp; bread</title>
      <base href="https://cdn.example-kitchen.test/">
      <meta property="og:title" content="Shakshuka &quot;for two&quot;">
      <meta name="Description" content="Eggs &eacute;n tomato">
      <meta itemprop="image" content="/x.jpg">
      <meta charset="utf-8">
      <script type="application/ld+json">{"@type":"Recipe","name":"Shakshuka &amp; Co","image":"hero.jpg"}</script>
      <script>var og = "<meta property='og:title' content='fake'>";</script>
      </head><body><p>hi</p></body></html>`);
    expect(raw.title).toBe("Shakshuka & bread");
    expect(raw.baseHref).toBe("https://cdn.example-kitchen.test/");
    expect(raw.metas).toEqual([
      { key: "og:title", content: 'Shakshuka "for two"' },
      { key: "description", content: "Eggs én tomato" },
      { key: "image", content: "/x.jpg" },
    ]);
    expect(raw.jsonLd).toEqual(['{"@type":"Recipe","name":"Shakshuka &amp; Co","image":"hero.jpg"}']);
  });

  it("parses broken markup like a browser: unclosed tags, attributes without quotes, tags in a title", () => {
    const raw = reader.read(
      "<title>A <b>bold</b> title</title><meta property=og:site_name content=Kitchen><meta property='og:description' content='x",
    );
    expect(raw.title).toBe("A <b>bold</b> title");
    expect(raw.metas[0]).toEqual({ key: "og:site_name", content: "Kitchen" });
    expect(extractPreview(raw, PAGE).title).toBe("A bold title");
  });

  it("end to end: without og:image the JSON-LD image is used, resolved against <base>; text is cleaned", () => {
    const raw = reader.read(`<head>
      <base href="https://cdn.example-kitchen.test/img/">
      <meta name="twitter:image" content="https://www.example-kitchen.test/tw.jpg">
      <meta property="og:description" content="  Eggs\n\n poached in a   spiced tomato &lt;i&gt;sauce&lt;/i&gt;. ">
      <script type="application/ld+json">[{"@type":"WebSite"},{"@type":"Recipe","name":"Shakshuka","image":{"@type":"ImageObject","url":"hero.jpg"}}]</script>
      </head>`);
    expect(extractPreview(raw, PAGE)).toEqual({
      title: "Shakshuka",
      siteName: null,
      description: "Eggs poached in a spiced tomato sauce.",
      finalUrl: PAGE,
      imageUrl: "https://cdn.example-kitchen.test/img/hero.jpg",
    });
  });

  it("a page with no metadata yields an empty preview, and huge pages are bounded", () => {
    expect(extractPreview(reader.read("<p>Just a page</p>"), PAGE)).toEqual({
      title: null,
      siteName: null,
      description: null,
      finalUrl: PAGE,
      imageUrl: null,
    });
    const many = `<head>${'<meta name="x" content="y">'.repeat(1000)}${'<script type="application/ld+json">{}</script>'.repeat(50)}</head>`;
    const raw = reader.read(many);
    expect(raw.metas.length).toBe(300);
    expect(raw.jsonLd.length).toBe(10);
  });
});
