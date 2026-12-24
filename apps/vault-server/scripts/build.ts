// Builds dist/server.mjs (any Node host) and .vercel/output (for `vercel deploy --prebuilt`).
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
rmSync(join(APP, "dist"), { recursive: true, force: true });
await build({
  entryPoints: [join(APP, "src/node.ts")],
  outfile: join(APP, "dist/server.mjs"),
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node22",
  // yaml is CommonJS inside and asks for `process`.
  banner: { js: 'import{createRequire as __cr}from"node:module";const require=__cr(import.meta.url);' },
  logLevel: "warning",
});
// Only our own part of .vercel: project.json beside it says which project this folder deploys to.
const output = join(APP, ".vercel/output");
rmSync(output, { recursive: true, force: true });
const fn = join(output, "functions/server.func");
mkdirSync(fn, { recursive: true });
cpSync(join(APP, "dist/server.mjs"), join(fn, "server.mjs"));
writeFileSync(
  join(fn, ".vc-config.json"),
  JSON.stringify({ runtime: "nodejs22.x", handler: "server.mjs", launcherType: "Nodejs", maxDuration: 30 }),
);
writeFileSync(
  join(output, "config.json"),
  JSON.stringify({ version: 3, routes: [{ src: "/.*", dest: "/server" }] }),
);
console.log("Built apps/vault-server/dist/server.mjs and apps/vault-server/.vercel/output");
