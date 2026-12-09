// HtmlMetaReader adapter on parse5 (spec 08 L10): the WHATWG parsing algorithm, so hostile markup is
// read the way a browser reads it. Only collects raw strings; every rule about them is domain code.
import type { HtmlMetaReader, RawPageMeta } from "@core/domain";
import { type DefaultTreeAdapterTypes, parse } from "parse5";

type Node = DefaultTreeAdapterTypes.Node;
type Element = DefaultTreeAdapterTypes.Element;

const MAX_NODES = 50_000;
const MAX_METAS = 300;
const MAX_JSON_LD = 10;

function isElement(node: Node): node is Element {
  return "tagName" in node;
}

function attr(el: Element, name: string): string | undefined {
  return el.attrs.find((a) => a.name === name)?.value;
}

function textOf(el: Element): string {
  let out = "";
  for (const child of el.childNodes) if (child.nodeName === "#text" && "value" in child) out += child.value;
  return out;
}

export class Parse5MetaReader implements HtmlMetaReader {
  read(html: string): RawPageMeta {
    const doc = parse(html, { scriptingEnabled: true });
    const out: RawPageMeta = { metas: [], jsonLd: [] };
    const stack: Node[] = [doc];
    let seen = 0;
    while (stack.length > 0 && seen++ < MAX_NODES) {
      const node = stack.pop() as Node;
      if (isElement(node)) {
        const tag = node.tagName;
        if (tag === "title" && out.title === undefined) out.title = textOf(node);
        else if (tag === "meta" && out.metas.length < MAX_METAS) {
          const key = attr(node, "property") ?? attr(node, "name") ?? attr(node, "itemprop");
          const content = attr(node, "content");
          if (key && content !== undefined) out.metas.push({ key: key.trim().toLowerCase(), content });
        } else if (tag === "base" && out.baseHref === undefined) {
          const href = attr(node, "href");
          if (href) out.baseHref = href;
        } else if (tag === "script" && out.jsonLd.length < MAX_JSON_LD) {
          if ((attr(node, "type") ?? "").trim().toLowerCase() === "application/ld+json")
            out.jsonLd.push(textOf(node));
        }
        // Templates' content is inert in a browser; it is not part of the page's metadata either.
      }
      if ("childNodes" in node) {
        for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push(node.childNodes[i] as Node);
      }
    }
    return out;
  }
}
