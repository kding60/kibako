// The vault as a folder on this computer.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { StaleFileError, type VaultFiles } from "@core/vault";

/** Links are not followed, so nothing outside the folder is read or written. */
function filesOf(root: string, dir = ""): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith(".") || entry.name === "node_modules") return [];
    const path = dir ? `${dir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return filesOf(root, path);
    return entry.isFile() ? [path] : [];
  });
}

const code = (error: unknown) => (error as NodeJS.ErrnoException).code;

export function diskFiles(root: string): VaultFiles {
  return {
    async read() {
      const all = filesOf(root);
      return {
        notes: new Map(
          all.filter((p) => p.endsWith(".md")).map((p) => [p, readFileSync(join(root, p), "utf8")]),
        ),
        others: all.filter((p) => !p.endsWith(".md")),
      };
    },
    async write({ path, text, previous }) {
      const file = join(root, path);
      if (previous === null) {
        mkdirSync(dirname(file), { recursive: true });
        try {
          writeFileSync(file, text, { flag: "wx" });
        } catch (error) {
          if (code(error) === "EEXIST") throw new StaleFileError();
          throw error;
        }
        return;
      }
      let now: string | null = null;
      try {
        now = readFileSync(file, "utf8");
      } catch (error) {
        if (code(error) !== "ENOENT") throw error;
      }
      if (now !== previous) throw new StaleFileError();
      writeFileSync(file, text);
    },
  };
}
