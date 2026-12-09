// `pnpm packs:export`: write packages/packs/dist/<type>/{schema.json,view.json,SKILL.md} (ADR-10).
// Generated artifacts for the community spec; never read at runtime. dist/ is gitignored.
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createPackRegistry } from "@core/domain";
import { defaultPacks } from "../src/index.ts";

const distDir = join(dirname(fileURLToPath(import.meta.url)), "..", "dist");
const registry = createPackRegistry(defaultPacks);

function yamlString(value: string): string {
  return JSON.stringify(value);
}

await rm(distDir, { recursive: true, force: true });
for (const pack of registry.list()) {
  const dir = join(distDir, pack.type);
  await mkdir(dir, { recursive: true });
  const schema = {
    ...registry.jsonSchema(pack.type),
    title: pack.displayName,
    description: pack.description,
    "x-pack": {
      type: pack.type,
      version: pack.version,
      icon: pack.icon,
      captureMode: pack.captureMode,
      identityFields: pack.identityFields,
      titleField: pack.titleField,
    },
  };
  const skill = `---\nname: ${pack.type}\ndescription: ${yamlString(pack.description)}\n---\n\n${pack.skill.trim()}\n`;
  await writeFile(join(dir, "schema.json"), `${JSON.stringify(schema, null, 2)}\n`);
  await writeFile(join(dir, "view.json"), `${JSON.stringify(pack.view, null, 2)}\n`);
  await writeFile(join(dir, "SKILL.md"), skill);
  console.log(`packs:export: wrote ${pack.type} → ${dir}`);
}
