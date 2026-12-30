// Folders as the person names them in settings, and which notes those keep out.

/** A Mac can write é in two ways, and capitals make no difference on most computers. */
const alike = (path: string) => path.normalize("NFC").toLowerCase();

/** "/Daily/ " → "daily": the way folders are compared. */
export const folderKey = (folder: string) => alike(folder.trim().replace(/^\/+|\/+$/g, ""));

/** The person's rough page, at the top of the vault: in no list, and an assistant has it only when it is given. */
export const SCRATCHPAD = "Scratchpad.md";

export const isScratchpad = (path: string): boolean => alike(path) === alike(SCRATCHPAD);

/** Kibako's own files (`_types`, `_suggestions`, `_site.md`), the scratchpad and everything in a folder that is left out. */
export function isLeftOut(path: string, folders: readonly string[]): boolean {
  const low = alike(path);
  return (
    path.startsWith("_") ||
    isScratchpad(path) ||
    folders.some((f) => {
      const key = folderKey(f);
      return key !== "" && low.startsWith(`${key}/`);
    })
  );
}

/** Where a note without a type goes when nobody says where. */
export const INBOX = "inbox";
