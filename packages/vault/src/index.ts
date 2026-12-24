// @core/vault: Kibako types and records as markdown files. Pure: no file system, no Obsidian.
export { isAddition } from "./access.ts";
export { firstLine } from "./first-line.ts";
export { imageFinder } from "./images.ts";
export {
  type Outcome,
  type PinnedNote,
  type Saved,
  StaleFileError,
  type VaultFiles,
  VaultLibrary,
  type VaultSnapshot,
} from "./library.ts";
export {
  type EditResult,
  newNoteText,
  noteTypeOf,
  type ParseOptions,
  parseNote,
  setCheckbox,
  setNoteType,
  setTaskDone,
  TYPE_PROPERTY,
  type VaultNote,
} from "./note.ts";
export { publicLinks, withoutComments } from "./public.ts";
export {
  applyChange,
  canDelete,
  parseSuggestion,
  SUGGESTIONS_FOLDER,
  type Suggestion,
  suggestionPath,
  suggestionText,
  versionOf,
} from "./suggestions.ts";
export { type Problem, splitNote } from "./text.ts";
export {
  type FieldDef,
  parseTypeFile,
  type SectionDef,
  TYPES_FOLDER,
  type TypeResult,
  typeIdAt,
  type VaultType,
} from "./type-file.ts";
