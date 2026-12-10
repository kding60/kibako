// apps/web route and server-action conventions, as checks instead of prose.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { ROOT, read, stripComments, walk } from "../src/files.ts";

const APP = "apps/web/app/(app)";
const pages = walk(APP, /^page\.tsx$/);

describe("dashboard routes (apps/web/app/(app))", () => {
  it("has at least one page (sanity)", () => {
    expect(pages.length).toBeGreaterThan(3);
  });

  it("every route segment with a page has its own loading.tsx (instant skeleton on param/sibling nav)", () => {
    const missing = pages.map(dirname).filter((d) => !existsSync(join(ROOT, d, "loading.tsx")));
    expect(missing).toEqual([]);
  });

  it("loading.tsx files use the shared skeletons", () => {
    const adHoc = walk(APP, /^loading\.tsx$/).filter((f) => !read(f).includes("loading-skeletons"));
    expect(adHoc).toEqual([]);
  });

  it("records/[id]/** pages render RecordNotFoundMessage inline, never notFound()", () => {
    const offenders = pages
      .filter((p) => p.startsWith(`${APP}/records/[id]/`))
      .filter((p) => /\bnotFound\(\)/.test(stripComments(read(p))));
    expect(offenders).toEqual([]);
  });

  it("pages use PageHeader (or RecordNotFoundMessage), never a raw <h1>", () => {
    const offenders = pages.filter((p) => /<h1[\s>]/.test(read(p)));
    expect(offenders).toEqual([]);
  });

  it("back links go through <BackLink>, not hand-rolled ArrowLeft links", () => {
    const offenders = walk("apps/web/app")
      .concat(walk("apps/web/components"))
      .filter((f) => !f.endsWith("back-link.tsx"))
      .filter((f) => /\bArrowLeft(Icon)?\b/.test(read(f)));
    expect(offenders).toEqual([]);
  });
});

describe('server actions ("use server" modules)', () => {
  const modules = walk("apps/web/lib").filter((f) => /^\s*["']use server["']/.test(read(f)));

  /** Exported async functions that take input from the client. */
  function inputActions(file: string): { name: string; body: string }[] {
    const sf = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const out: { name: string; body: string }[] = [];
    sf.forEachChild((node) => {
      if (
        ts.isFunctionDeclaration(node) &&
        node.name &&
        node.body &&
        node.parameters.length > 0 &&
        node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
      ) {
        out.push({ name: node.name.text, body: node.body.getText(sf) });
      }
    });
    return out;
  }

  it("found the action modules (sanity)", () => {
    expect(modules.length).toBeGreaterThan(5);
  });

  it("every action with input authenticates and zod-parses it before doing anything else", () => {
    const offenders = modules.flatMap((file) =>
      inputActions(file)
        .filter(({ body }) => {
          const auth = body.search(/\brequire(User|Session)\w*\(/);
          const parse = body.search(/\.safeParse\(|\.parse\(/);
          const service = body.search(/\bgetServices\(/);
          return auth < 0 || parse < 0 || (service >= 0 && service < parse);
        })
        .map(({ name }) => `${file}#${name}`),
    );
    expect(offenders).toEqual([]);
  });
});
