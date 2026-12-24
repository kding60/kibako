import { describe, expect, it } from "vitest";
import { isWidthQuery, scopeCss, scopeSelector } from "../css/scope.ts";

const min = (css: string) => css.replace(/\s+/g, " ").trim();

describe("scopeSelector", () => {
  it.each([
    [".p-4", ".kibako .p-4"],
    [":root", ".kibako"],
    [":root.dark", ".theme-dark .kibako"],
    ["body", ".kibako"],
    ["*", ".kibako *"],
    [".body-text", ".kibako .body-text"],
  ])("%s → %s", (from, to) => {
    expect(scopeSelector(from)).toBe(to);
  });
});

describe("isWidthQuery", () => {
  it.each([
    ["(width >= 40rem)", true],
    ["(min-width: 40rem)", true],
    ["(width >= 40rem) and (width < 64rem)", true],
    ["(min-width: calc(40rem + 1px))", true],
    ["(hover: hover)", false],
    ["print", false],
    ["(prefers-reduced-motion: reduce)", false],
  ])("%s: %s", (params, expected) => {
    expect(isWidthQuery(params)).toBe(expected);
    expect(isWidthQuery(params)).toBe(expected);
  });
});

describe("scopeCss", () => {
  it("flattens layers, scopes every rule and makes breakpoints follow the pane", () => {
    const css =
      "@layer theme, base; @layer base { h1, .a:is(b, i) { color: red } } @media (width >= 40rem) { .b { top: 0 } }";
    expect(min(scopeCss(css))).toBe(
      ".kibako h1, .kibako .a:is(b, i) { color: red } @container kibako (width >= 40rem) { .kibako .b { top: 0 } }",
    );
  });

  it("turns narrower-than breakpoints around", () => {
    expect(min(scopeCss("@media not all and (min-width:40rem) { .b { top: 0 } }"))).toBe(
      "@container kibako not (min-width:40rem) { .kibako .b { top: 0 } }",
    );
  });

  it("leaves nested rules and keyframe steps alone", () => {
    const css =
      ".a { &:hover { @media (hover: hover) { top: 0 } } } @keyframes spin { to { rotate: 1turn } }";
    expect(min(scopeCss(css))).toBe(`.kibako ${css}`);
  });
});
