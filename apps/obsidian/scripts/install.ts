// node scripts/install.ts <vault>: build, then copy the plugin, the skill and the starter types into a vault.
// Notes are never touched, and a type file that is already there is the person's own and is kept.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildAll, DIST } from "./build.ts";

const vault = process.argv[2] ? resolve(process.env.INIT_CWD ?? process.cwd(), process.argv[2]) : null;
if (!vault || !existsSync(join(vault, ".obsidian"))) {
  console.error("Usage: pnpm obsidian:install <vault>  (a folder Obsidian has opened as a vault)");
  process.exit(1);
}
await buildAll();
const put = (from: string, to: string) => {
  mkdirSync(join(vault, to), { recursive: true });
  cpSync(join(DIST, from), join(vault, to), { recursive: true });
  console.log(`installed ${to}`);
};
put("plugin", ".obsidian/plugins/kibako");
put("skill", ".claude/skills/kibako");
mkdirSync(join(vault, "_types"), { recursive: true });
for (const name of readdirSync(join(DIST, "types"))) {
  const target = join(vault, "_types", name);
  if (existsSync(target)) {
    const same = readFileSync(target, "utf8") === readFileSync(join(DIST, "types", name), "utf8");
    console.log(`kept      _types/${name} (${same ? "up to date" : "yours; it differs from the starter"})`);
  } else {
    cpSync(join(DIST, "types", name), target);
    console.log(`installed _types/${name}`);
  }
}
console.log("Now turn on Kibako in Obsidian: Settings → Community plugins.");
