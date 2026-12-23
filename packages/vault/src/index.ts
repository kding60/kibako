// @core/vault: Kibako types and records as markdown files. Pure: no file system, no Obsidian.
export { isAddition, judge, ownKeys, type Verdict } from "./access.ts";
export { noteText } from "./compose.ts";
export { LOG_KINDS, parseMinutes } from "./items.ts";
export {
  type NoteSummary,
  type Outcome,
  type PinnedNote,
  type Saved,
  StaleFileError,
  suggestionsIn,
  type VaultFiles,
  VaultLibrary,
  type VaultSnapshot,
} from "./library.ts";
export {
  type EditResult,
  imageTarget,
  newNoteText,
  noteTypeOf,
  type ParseOptions,
  parseNote,
  setCheckbox,
  setTaskDone,
  TYPE_PROPERTY,
  type VaultNote,
} from "./note.ts";
export { publicLinks, withoutComments } from "./public.ts";
export {
  applyChange,
  parseSuggestion,
  SUGGESTIONS_FOLDER,
  type Suggestion,
  suggestionPath,
  suggestionText,
} from "./suggestions.ts";
export type { Problem } from "./text.ts";
export {
  type FieldDef,
  parseTypeFile,
  type SectionDef,
  type TypeResult,
  type VaultType,
} from "./type-file.ts";

/** The vault folder that holds the type files. */
export const TYPES_FOLDER = "_types";
