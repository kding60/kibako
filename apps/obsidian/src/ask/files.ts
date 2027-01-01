// Pictures, PDFs, Office files and text files that the person adds to a question: what they are, and how they go to
// the assistant. No Obsidian here.
import { type OfficeText, officeText, TooLong } from "./office.ts";

export interface Attached {
  id: string;
  name: string;
  /** Of an Office file only the text is kept. */
  kind: "picture" | "pdf" | "text";
  /** Only the start of a long text goes along. */
  isPart: boolean;
  /** Null when it was kept with its chat and is not there any more. */
  file: Blob | null;
}

/** A part of a message that is not words, as Claude reads it. */
export type FileBlock =
  | { type: "image"; source: { type: "base64"; media_type: string; data: string } }
  | {
      type: "document";
      title: string;
      source: { type: "base64"; media_type: "application/pdf"; data: string };
    };

/** For the person as it is. */
export class CantAttach extends Error {}

export const MOST_FILES = 20;
/** Of one question. Claude takes 32 MB, in which a file is a third larger than here, with all that was said before. */
const MOST_BYTES = 20_000_000;
/** Of all texts in it. */
const MOST_TEXT = 1_000_000;
/** Of a text, in letters. */
export const LONGEST_TEXT = 200_000;
/** Of a side of a picture. Claude makes larger ones smaller itself, and takes none that are much larger. */
const LONGEST_SIDE = 2000;
/** Of a picture that is kept as sharp as it is. */
const MOST_OF_PICTURE = 3_500_000;

const cant = (name: string, why: string) => new CantAttach(`“${name}” can’t be added: ${why}`);

/** Whether there is room for one more. Throws when there isn't. */
export function checkRoom(files: readonly Attached[], one: Attached): void {
  if (files.length >= MOST_FILES) throw cant(one.name, `${MOST_FILES} files are the most for one question.`);
  const all = [...files, one];
  const sizeOf = (some: readonly Attached[]) => some.reduce((sum, { file }) => sum + (file?.size ?? 0), 0);
  if (sizeOf(all) > MOST_BYTES) throw tooLarge(one.name);
  if (one.kind === "text" && sizeOf(all.filter(({ kind }) => kind === "text")) > MOST_TEXT)
    throw cant(one.name, "it is more text than fits in one question.");
}
/** Those that go beside the others in one question: of more than fit, the last ones. */
export function thatFit(more: readonly Attached[], files: readonly Attached[]): Attached[] {
  const going = [...files];
  for (const one of [...more].reverse())
    try {
      checkRoom(going, one);
      going.push(one);
    } catch {
      // Left out.
    }
  return more.filter((one) => going.includes(one));
}
const tooLarge = (name: string) => cant(name, "20 MB is the most for one question.");

/** What a file is for the assistant. */
export async function attachedFrom(
  file: File,
  name = file.name,
  draw: (file: Blob) => Promise<Blob | null> = drawn,
): Promise<Attached> {
  const one = { id: crypto.randomUUID(), name, isPart: false };
  if (file.type.startsWith("image/") || /\.hei[cf]$/i.test(name)) {
    const picture = await draw(file).catch(() => null);
    if (!picture)
      throw cant(name, "this kind of picture can’t be read here. Save it as a JPEG or PNG first.");
    return { ...one, kind: "picture", file: picture };
  }
  let start: string;
  try {
    start = await file.slice(0, 1024).text();
  } catch {
    // Such as a folder.
    throw cant(name, "it could not be read.");
  }
  // Some PDFs have something else before it. A text can also be about PDFs.
  const isPdf = /^\s*%PDF-\d/.test(start) || (start.includes("%PDF-") && (await textOf(file)) === null);
  if (isPdf) {
    if (file.size > MOST_BYTES) throw tooLarge(name);
    // A copy: the file itself may be changed or deleted before it goes, or before it is asked about again.
    return { ...one, kind: "pdf", file: new Blob([await file.arrayBuffer()], { type: file.type }) };
  }
  const office = start.startsWith("PK\x03\x04") ? await officeTextOf(file, name) : null;
  const text = office?.text ?? (await textOf(file));
  if (text === null) throw cant(name, await whyNot(file, name));
  // One letter more than goes along, by which it is known to be longer.
  const kept = new Blob([text.slice(0, LONGEST_TEXT + 1)], { type: "text/plain" });
  return { ...one, kind: "text", isPart: text.length > LONGEST_TEXT || office?.isCut === true, file: kept };
}

async function officeTextOf(file: File, name: string): Promise<OfficeText | null> {
  try {
    return await officeText(file, LONGEST_TEXT);
  } catch (error) {
    if (error instanceof TooLong)
      throw cant(name, "there is too much in it. Save the part you need as a file of its own first.");
    throw cant(name, "it could not be read. It may be damaged.");
  }
}

/** In words for the person, of a file that is none of those that can be read. */
async function whyNot(file: File, name: string): Promise<string> {
  const start = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  // How Office saved before 2007, and how it still saves what has a password.
  if ([0xd0, 0xcf, 0x11, 0xe0].every((byte, at) => start[at] === byte))
    return "it has a password or is in an old format. Save it without one as .xlsx, .docx or .pptx first.";
  if (/\.(?:csv|tsv|txt)$/i.test(name))
    return "its letters can’t be read. Save it as UTF-8 first, which Excel calls “CSV UTF-8”.";
  return "only pictures, PDFs, text files and Word, Excel and PowerPoint files can be read. Save it as a PDF first.";
}

/** Null when it is something else. What is past the longest that goes along is not looked at. */
async function textOf(file: Blob): Promise<string | null> {
  // No letter takes more than four bytes. The last one may be cut in two.
  const most = LONGEST_TEXT * 4 + 4;
  const bytes = await file.slice(0, most).arrayBuffer();
  const [first, second] = new Uint8Array(bytes);
  // What Excel saves as Unicode text begins like this.
  const encoding =
    first === 0xff && second === 0xfe ? "utf-16le" : first === 0xfe && second === 0xff ? "utf-16be" : "utf-8";
  try {
    const text = new TextDecoder(encoding, { fatal: true }).decode(bytes, { stream: file.size > most });
    return text.includes("\0") ? null : text;
  } catch {
    return null;
  }
}

/** What goes to the assistant: the words of a text, or a part of the message for any other. */
export async function contentOf({
  kind,
  name,
  file,
}: Attached): Promise<{ text: string } | { block: FileBlock }> {
  if (!file) throw new Error(`${name} is gone`);
  if (kind === "text") return { text: await file.text() };
  const data = await base64Of(file);
  return {
    block:
      kind === "pdf"
        ? { type: "document", title: name, source: { type: "base64", media_type: "application/pdf", data } }
        : { type: "image", source: { type: "base64", media_type: file.type, data } },
  };
}

const base64Of = (file: Blob): Promise<string> =>
  new Promise((done, failed) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result).replace(/^[^,]*,/, ""));
    reader.onerror = () => failed(reader.error);
    reader.readAsDataURL(file);
  });

/**
 * A picture is always drawn anew: Claude doesn't turn it the right way up, and any kind can say where it was taken.
 * Of one that moves, Claude sees only the first picture anyway. Null when it can't be drawn.
 */
async function drawn(file: Blob): Promise<Blob | null> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const { naturalWidth: width, naturalHeight: height } = image;
    if (width === 0 || height === 0) return null;
    const scale = Math.min(1, LONGEST_SIDE / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
    const as = (type: string, quality?: number) =>
      new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality));
    // Such as a picture of the screen, with small letters in it.
    if (/^image\/(?:png|gif)$/.test(file.type) && scale === 1) {
      const sharp = await as("image/png");
      if (sharp && sharp.size <= MOST_OF_PICTURE) return sharp;
    }
    return await as("image/webp", 0.9);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * The files that are pasted; none when it is words that are. A table or a page is copied as words with a picture of
 * them, and a file with its name as the words.
 */
export function pastedFiles(from: Pick<DataTransfer, "files" | "getData">): File[] {
  const files = [...from.files];
  const words = from.getData("text/plain").trim();
  return words === "" || files.some(({ name }) => words.includes(name)) ? files : [];
}

/** A picture that is pasted has no name of its own. */
export function nameFor(file: File, files: readonly Attached[]): string {
  if (!/^image\.\w+$/.test(file.name)) return file.name;
  const names = files.map(({ name }) => name);
  const pasted = "Pasted picture";
  let name = pasted;
  for (let n = 2; names.includes(name); n++) name = `${pasted} ${n}`;
  return name;
}

export const namesOf = (files: readonly Attached[] = []): string => files.map(({ name }) => name).join(", ");
