// The web app's stylesheet, made safe to load inside another page (Obsidian, the public site): every
// rule applies only under `.kibako`, cascade layers are flattened (the page's own unlayered rules would
// otherwise win), and breakpoints follow the pane's width instead of the window's.
import postcss, { type AtRule, type ChildNode, type Container, type Rule } from "postcss";

export const SCOPE = ".kibako";

/** Split a selector list at its top-level commas. */
function selectorsOf(selector: string): string[] {
  return postcss.list.comma(selector);
}

export function scopeSelector(selector: string): string {
  const s = selector.trim();
  // The web app's page-level selectors are this scope's root.
  const root = /^(?::root|:host|html|body)(?:\.(light|dark))?(?![\w-])/.exec(s);
  if (root) {
    const theme = root[1] ? `.theme-${root[1]} ` : "";
    return `${theme}${SCOPE}${s.slice(root[0].length)}`;
  }
  return `${SCOPE} ${s}`;
}

const WIDTH =
  /\(\s*(?:(?:min-|max-)?width\s*(?::|[<>]=?)[^()]*(?:\([^()]*\)[^()]*)*|[^()]*[<>]=?\s*width[^()]*)\)/g;

/** `(width >= 40rem)` and the like, and nothing but widths. */
export function isWidthQuery(params: string): boolean {
  return (
    WIDTH.test(params) &&
    params
      .replace(WIDTH, "")
      .replace(/\band\b/g, "")
      .trim() === ""
  );
}

function hasAncestor(node: ChildNode, test: (parent: Container) => boolean): boolean {
  for (let p = node.parent as Container | undefined; p; p = p.parent as Container | undefined) {
    if (test(p)) return true;
  }
  return false;
}

export function scopeCss(css: string): string {
  const root = postcss.parse(css);
  root.walkAtRules("layer", (at) => {
    if (at.nodes) at.replaceWith(at.nodes);
    else at.remove();
  });
  root.walkAtRules("media", (at) => {
    WIDTH.lastIndex = 0;
    // "narrower than" is written `not all and (min-width: …)`; containers say `not (min-width: …)`.
    const query = at.params.replace(/^not all and /, "");
    if (!isWidthQuery(query)) return;
    at.name = "container";
    at.params = `kibako ${query === at.params ? "" : "not "}${query}`;
  });
  root.walkRules((rule: Rule) => {
    // Nested rules (`&:hover`) inherit the scope; keyframe steps are not selectors.
    if (
      hasAncestor(
        rule,
        (p) => p.type === "rule" || (p.type === "atrule" && /keyframes$/.test((p as AtRule).name)),
      )
    )
      return;
    rule.selectors = [...new Set(selectorsOf(rule.selector).map(scopeSelector))];
  });
  return root.toString();
}
