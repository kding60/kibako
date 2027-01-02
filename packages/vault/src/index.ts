// @core/vault: Kibako types and records as markdown files. Pure: no file system, no Obsidian.
export { isAddition, withoutLoading } from "./access.ts";
export { firstLine, firstWords, wordsAround } from "./first-line.ts";
export { folderKey, INBOX, isLeftOut, isScratchpad, SCRATCHPAD } from "./folders.ts";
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
  ARCHIVED_PROPERTY,
  type EditResult,
  newNoteText,
  noteTypeOf,
  type ParseOptions,
  parseNote,
  setArchived,
  setLogDay,
  setNoteType,
  setProperty,
  setTaskDone,
  setTaskDue,
  setTitle,
  TYPE_PROPERTY,
  type VaultNote,
} from "./note.ts";
export { headingWords, type Part, partsOf, startOf } from "./parts.ts";
export {
  applyChange,
  canDelete,
  changeInWords,
  languageAt,
  parseSuggestion,
  SUGGESTIONS_FOLDER,
  type Suggestion,
  suggestionPath,
  suggestionText,
  versionOf,
} from "./suggestions.ts";
export { labelOf, type Problem, splitNote } from "./text.ts";
export {
  type FieldDef,
  parseTypeFile,
  type SectionDef,
  type Starter,
  TYPES_FOLDER,
  type TypeResult,
  typeIdAt,
  type VaultType,
} from "./type-file.ts";
export { fenceTracker } from "./view/fence.ts";
export { setSection, type WriteResult } from "./write-section.ts";
export { readProperties } from "./yaml.ts";
