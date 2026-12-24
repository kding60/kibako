import { readFileSync } from "node:fs";
import { parseTypeFile, type VaultType } from "../src/index.ts";

export const starter = (id: string) => readFileSync(new URL(`../types/${id}.md`, import.meta.url), "utf8");

export function typeOf(id: string, text = starter(id)): VaultType {
  const { type, problems } = parseTypeFile(id, text);
  if (!type) throw new Error(problems.map((p) => `${p.line}: ${p.message}`).join("\n"));
  return type;
}

/** A type file around a yaml body. */
export const typeFile = (yaml: string) => `# T\n\n\`\`\`yaml\n${yaml.trim()}\n\`\`\`\n`;
