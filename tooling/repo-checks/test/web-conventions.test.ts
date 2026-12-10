// apps/web route and server-action conventions, as checks instead of prose.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { code, importsOf, ROOT, read, sourceFile, walk } from "../src/files.ts";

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
    const adHoc = walk(APP, /^loading\.tsx$/).filter(
      (f) => !importsOf(f).some((s) => s.endsWith("loading-skeletons")),
    );
    expect(adHoc).toEqual([]);
  });

  it("nothing under records/[id] calls or imports notFound (render RecordNotFoundMessage inline)", () => {
    const offenders = walk(`${APP}/records/[id]`)
      .filter((f) => !f.endsWith("/not-found.tsx"))
      .filter((f) => /\bnotFound\b/.test(code(f)));
    expect(offenders).toEqual([]);
  });

  it("pages use PageHeader (or RecordNotFoundMessage), never a raw <h1>", () => {
    expect(pages.filter((p) => /<h1[\s>]/.test(code(p)))).toEqual([]);
  });

  it("back links go through <BackLink>, not hand-rolled ArrowLeft links", () => {
    const offenders = [...walk("apps/web/app"), ...walk("apps/web/components")]
      .filter((f) => !f.endsWith("back-link.tsx"))
      .filter((f) => /\bArrowLeft(Icon)?\b/.test(code(f)));
    expect(offenders).toEqual([]);
  });
});

describe('server actions ("use server" modules)', () => {
  const isUseServer = (sf: ts.SourceFile) => {
    const first = sf.statements[0];
    return (
      first !== undefined &&
      ts.isExpressionStatement(first) &&
      ts.isStringLiteral(first.expression) &&
      first.expression.text === "use server"
    );
  };
  const modules = [...walk("apps/web/lib"), ...walk("apps/web/app")].filter((f) =>
    isUseServer(sourceFile(f)),
  );

  /** Exported functions (declarations or `const x = async (…) =>`) that take input from the client. */
  function inputActions(file: string): { name: string; body: string }[] {
    const sf = sourceFile(file);
    const exported = (n: ts.Node) =>
      ts.canHaveModifiers(n) &&
      (ts.getModifiers(n) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    const out: { name: string; body: string }[] = [];
    for (const node of sf.statements) {
      if (
        ts.isFunctionDeclaration(node) &&
        node.name &&
        node.body &&
        exported(node) &&
        node.parameters.length > 0
      ) {
        out.push({ name: node.name.text, body: node.body.getText(sf) });
      }
      if (ts.isVariableStatement(node) && exported(node)) {
        for (const d of node.declarationList.declarations) {
          const init = d.initializer;
          if (
            init &&
            (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) &&
            init.parameters.length > 0 &&
            ts.isIdentifier(d.name)
          ) {
            out.push({ name: d.name.text, body: init.body.getText(sf) });
          }
        }
      }
    }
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
          const parse = body.search(/(?<!\bJSON)\.(safeParse|parse)\(/);
          const service = body.search(/\bgetServices\(/);
          return auth < 0 || parse < 0 || (service >= 0 && service < parse);
        })
        .map(({ name }) => `${file}#${name}`),
    );
    expect(offenders).toEqual([]);
  });
});

describe("cookie-authenticated mutating route handlers", () => {
  // Server actions get Next's Origin check; route handlers don't. A POST/PUT/PATCH/DELETE under app/
  // that trusts the session cookie must check Origin itself (see lib/server/media-routes.ts).
  const EXEMPT = [
    /app\/api\/auth\//, // Better Auth does its own CSRF/origin checks
    /app\/api\/mcp\//, // bearer tokens, not cookies
    /app\/api\/cron\//, // bearer secret
    /app\/\.well-known\//,
  ];
  it("check Origin (allowedOrigins / appOrigins)", () => {
    const handlers = walk("apps/web/app", /^route\.ts$/).filter((f) =>
      /export (async function|const) (POST|PUT|PATCH|DELETE)\b/.test(read(f)),
    );
    expect(handlers.length).toBeGreaterThan(0);
    const offenders = handlers
      .filter((f) => !EXEMPT.some((re) => re.test(f)))
      .filter((f) => !/\ballowedOrigins\b|\bappOrigins\b/.test(code(f)));
    expect(offenders).toEqual([]);
  });
});
