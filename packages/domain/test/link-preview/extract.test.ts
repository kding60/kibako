// Pure preview rules (spec 08 §5): text cleaning, URL rules, metadata precedence and JSON-LD.
import { describe, expect, it } from "vitest";
import {
  cleanPreviewText,
  decodeEntities,
  extractPreview,
  findJsonLdRecipe,
  isPreviewable,
  isYouTubeHost,
  normalizePreviewUrl,
  type RawPageMeta,
  resolveImageUrl,
  siteLabel,
} from "../../src/index.ts";

const PAGE = "https://www.example-kitchen.test/recipes/pad-thai";
const meta = (m: Partial<RawPageMeta>): RawPageMeta => ({ metas: [], jsonLd: [], ...m });

describe("cleanPreviewText", () => {
  it("decodes entities, strips tags and comments, collapses whitespace", () => {
    expect(
      cleanPreviewText("  Crème&nbsp;br&ucirc;l&eacute;e &amp;  <b>more</b>\n\t<!-- x -->done ", 100),
    ).toBe("Crème brûlée & more done");
    expect(cleanPreviewText("&#60;script&#62;alert(1)&#60;/script&#62; ok", 100)).toBe("alert(1) ok");
    expect(cleanPreviewText("&amp;lt;b&amp;gt;double&amp;lt;/b&amp;gt;", 100)).toBe("double");
  });

  it("removes control, zero-width and bidi override characters", () => {
    expect(cleanPreviewText("a\u0000b‮c​d﻿e\u0007", 100)).toBe("abcde");
    expect(cleanPreviewText("a\u061Cb\u2066c\u2069", 100)).toBe("abc"); // Arabic letter mark, isolates
  });

  it("caps by code points with an ellipsis; empty → null; non-strings → null", () => {
    expect(cleanPreviewText("😀😀😀😀😀", 3)).toBe("😀😀…");
    expect(cleanPreviewText("abcdef", 6)).toBe("abcdef");
    expect(cleanPreviewText("   <br/>  ", 10)).toBeNull();
    expect(cleanPreviewText(42, 10)).toBeNull();
    expect(cleanPreviewText(undefined, 10)).toBeNull();
  });

  it("decodeEntities handles numeric, hex, unknown and invalid references", () => {
    expect(decodeEntities("&#x1F600; &#39; &unknown; &#0; &#xD800;")).toBe("😀 ' &unknown; � �");
  });
});

describe("URL rules", () => {
  it("normalizePreviewUrl keeps http(s), drops credentials and fragment, refuses the rest", () => {
    expect(normalizePreviewUrl(" https://user:pw@Example.test/a?b=1#frag ")).toBe(
      "https://example.test/a?b=1",
    );
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "ftp://x.test/", "notaurl", "", 7, null]) {
      expect(normalizePreviewUrl(bad)).toBeUndefined();
    }
    expect(normalizePreviewUrl(`https://x.test/${"a".repeat(2100)}`)).toBeUndefined();
  });

  it("YouTube and non-standard ports are not previewable", () => {
    for (const host of [
      "youtube.com",
      "www.youtube.com",
      "m.youtube.com",
      "youtu.be",
      "www.youtube-nocookie.com",
    ]) {
      expect(isYouTubeHost(host)).toBe(true);
    }
    expect(isYouTubeHost("notyoutube.com")).toBe(false);
    expect(isPreviewable("https://youtu.be/abc")).toBe(false);
    expect(isPreviewable("https://example.test:8443/")).toBe(false);
    expect(isPreviewable("http://example.test:80/")).toBe(true);
    expect(isPreviewable("https://example.test/")).toBe(true);
  });

  it("siteLabel drops www.", () => {
    expect(siteLabel(PAGE)).toBe("example-kitchen.test");
  });

  it("resolveImageUrl resolves relative URLs against <base> then the page and refuses non-http(s)", () => {
    expect(resolveImageUrl("/img/a.jpg", PAGE)).toBe("https://www.example-kitchen.test/img/a.jpg");
    expect(resolveImageUrl("a.jpg", PAGE, "https://cdn.example.test/assets/")).toBe(
      "https://cdn.example.test/assets/a.jpg",
    );
    expect(resolveImageUrl("a.jpg", PAGE, "javascript:alert(1)")).toBe(
      "https://www.example-kitchen.test/recipes/a.jpg",
    );
    expect(resolveImageUrl("//cdn.example.test/x.jpg", PAGE)).toBe("https://cdn.example.test/x.jpg");
    expect(resolveImageUrl("https://u:p@cdn.example.test/x.jpg#f", PAGE)).toBe(
      "https://cdn.example.test/x.jpg",
    );
    for (const bad of [
      "data:image/png;base64,AAAA",
      "javascript:x",
      "file:///etc/passwd",
      "http://x.test:6379/a.jpg",
      " ",
    ]) {
      expect(resolveImageUrl(bad, PAGE)).toBeUndefined();
    }
  });
});

describe("extractPreview", () => {
  it("prefers Open Graph, then Twitter, then JSON-LD, then <title>", () => {
    const m = meta({
      title: "Title tag",
      metas: [
        { key: "twitter:title", content: "Twitter title" },
        { key: "og:title", content: "OG title" },
        { key: "description", content: "Plain description" },
        { key: "twitter:description", content: "Twitter description" },
        { key: "og:site_name", content: "Example Kitchen" },
        { key: "twitter:image", content: "https://img.test/tw.jpg" },
        { key: "og:image", content: "/og.jpg" },
      ],
    });
    expect(extractPreview(m, PAGE)).toEqual({
      title: "OG title",
      siteName: "Example Kitchen",
      description: "Twitter description",
      finalUrl: PAGE,
      imageUrl: "https://www.example-kitchen.test/og.jpg",
    });
    expect(extractPreview(meta({ title: "Only <title>" }), PAGE)).toMatchObject({
      title: "Only",
      siteName: null,
      description: null,
      imageUrl: null,
    });
  });

  it("uses the JSON-LD Recipe (in @graph, lists, ImageObject) for the image after og:image, and as a text fallback", () => {
    const ld = JSON.stringify({
      "@context": "https://schema.org",
      "@graph": [
        { "@type": "WebPage", name: "Page" },
        {
          "@type": ["Recipe", "Thing"],
          name: "Pad Thai &amp; Friends",
          description: "<p>Rice noodles</p>",
          image: [{ "@type": "ImageObject", url: "https://img.test/ld.jpg" }, "https://img.test/2.jpg"],
          publisher: { "@type": "Organization", name: "LD Kitchen" },
        },
      ],
    });
    const m = meta({
      jsonLd: ["{ not json", ld],
      metas: [{ key: "twitter:image", content: "https://img.test/tw.jpg" }],
    });
    expect(extractPreview(m, PAGE)).toMatchObject({
      title: "Pad Thai & Friends",
      description: "Rice noodles",
      siteName: "LD Kitchen",
      imageUrl: "https://img.test/ld.jpg",
    });
    // og:image (the page's share image) wins over the JSON-LD list.
    const withOg = meta({ jsonLd: [ld], metas: [{ key: "og:image", content: "https://img.test/og.jpg" }] });
    expect(extractPreview(withOg, PAGE).imageUrl).toBe("https://img.test/og.jpg");
  });

  it("findJsonLdRecipe handles a string image, mainEntity, schema.org IRIs and ignores huge or deep input", () => {
    expect(
      findJsonLdRecipe([JSON.stringify({ "@type": "http://schema.org/Recipe", image: "a.jpg" })]),
    ).toMatchObject({
      image: "a.jpg",
    });
    expect(
      findJsonLdRecipe([JSON.stringify({ mainEntity: { "@type": "Recipe", name: "x" } })]),
    ).toMatchObject({
      name: "x",
    });
    let deep: unknown = { "@type": "Recipe", name: "deep" };
    for (let i = 0; i < 20; i++) deep = [deep];
    expect(findJsonLdRecipe([JSON.stringify(deep)])).toBeUndefined();
    expect(findJsonLdRecipe([`[${" ".repeat(300 * 1024)}]`])).toBeUndefined();
  });

  it("a broken og:image:secure_url does not hide a good og:image", () => {
    const m = meta({
      metas: [
        { key: "og:image:secure_url", content: "javascript:alert(1)" },
        { key: "og:image", content: "https://img.test/og.jpg" },
        { key: "twitter:image", content: "https://img.test/tw.jpg" },
      ],
    });
    expect(extractPreview(m, PAGE).imageUrl).toBe("https://img.test/og.jpg");
  });

  it("drops hostile or unusable image URLs and falls through to the next candidate", () => {
    const m = meta({
      metas: [
        { key: "og:image", content: "javascript:alert(1)" },
        { key: "twitter:image", content: "https://img.test/ok.jpg" },
      ],
    });
    expect(extractPreview(m, PAGE).imageUrl).toBe("https://img.test/ok.jpg");
  });

  it("caps every text field", () => {
    const long = "x".repeat(5000);
    const out = extractPreview(
      meta({
        metas: [
          { key: "og:title", content: long },
          { key: "og:site_name", content: long },
          { key: "og:description", content: long },
        ],
      }),
      PAGE,
    );
    expect(Array.from(out.title ?? "")).toHaveLength(300);
    expect(Array.from(out.siteName ?? "")).toHaveLength(100);
    expect(Array.from(out.description ?? "")).toHaveLength(500);
  });
});
