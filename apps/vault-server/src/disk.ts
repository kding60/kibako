// The vault as a folder on this computer.
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { StaleFileError, type VaultFiles } from "@core/vault";
import { readVault, textOf } from "@core/vault/disk";

/** Refuses a folder that is really a link to somewhere else. */
function insideOnly(root: string, file: string): void {
  let folder = dirname(file);
  while (!existsSync(folder)) folder = dirname(folder);
  const real = realpathSync(folder);
  const home = realpathSync(root);
  if (real !== home && !real.startsWith(home + sep))
    throw new Error(`${folder} is a link to a folder outside the vault`);
}

const code = (error: unknown) => (error as NodeJS.ErrnoException).code;

export function diskFiles(root: string): VaultFiles {
  return {
    read: async () => readVault(root),
    async write({ path, text, previous }) {
      const file = join(root, path);
      insideOnly(root, file);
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
        now = textOf(file);
      } catch (error) {
        if (code(error) !== "ENOENT") throw error;
      }
      if (now !== previous) throw new StaleFileError();
      writeFileSync(file, text);
    },
  };
}
