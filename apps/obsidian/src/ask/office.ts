// The words of Word, Excel and PowerPoint files, as text for the assistant. They are zip files with XML in them.
// No Obsidian here.

/** What is in the parts that are read, unpacked. A small file can hold far more than there is memory for. */
const MOST_UNPACKED = 40_000_000;
/** Of one sheet. What is past it is left out: a row is longer there than in the text that is made of it. */
const MOST_OF_SHEET = 10_000_000;
/** Of what is packed, at a time: one piece can unpack to a thousand times as much before its size is known. */
const PIECE = 16_384;

/** By how it begins: what Excel saves as Unicode text does so with a mark, and XML always with a "<". */
export function encodingOf([first, second]: Uint8Array): string {
  if ((first === 0xff && second === 0xfe) || (first === 0x3c && second === 0)) return "utf-16le";
  if ((first === 0xfe && second === 0xff) || (first === 0 && second === 0x3c)) return "utf-16be";
  return "utf-8";
}

/** More than can be read here. */
export class TooLong extends Error {}

export interface OfficeText {
  text: string;
  /** More is in the file than in the text. */
  isCut: boolean;
}

/** Null when it is another kind of file. What is past the longest may be left out. Throws when it is damaged. */
export async function officeText(file: Blob, longest: number): Promise<OfficeText | null> {
  const zip = await Zip.of(file);
  const main = [...(await zip.linksOf("")).values()].find(({ type }) => type === "officeDocument")?.target;
  if (!main || !/\.xml$/i.test(main)) return null;
  const root = (await zip.xml(main)).documentElement;
  if (root.localName === "workbook") return workbookText(zip, main, root, longest);
  if (root.localName === "document") return { text: await documentText(zip, main, root), isCut: false };
  // It stops only when it is longer than the longest.
  if (root.localName === "presentation")
    return { text: await slidesText(zip, main, root, longest), isCut: false };
  return null;
}

// --- The zip file ---

interface Link {
  /** The last word of its type, such as "worksheet". */
  type: string;
  /** A part of the file, or an address when it is outside. */
  target: string;
  isOutside: boolean;
}

class Zip {
  private left = MOST_UNPACKED;
  private constructor(
    private readonly file: Blob,
    private readonly parts: ReadonlyMap<string, { isPacked: boolean; size: number; at: number }>,
  ) {}

  static async of(file: Blob): Promise<Zip> {
    // The list of parts is at the end, before a comment of at most 65,535 bytes.
    const end = await viewOf(file, Math.max(0, file.size - 65_557), file.size);
    let at = end.byteLength - 22;
    while (at >= 0 && end.getUint32(at, true) !== 0x06054b50) at--;
    if (at < 0) throw new Error("no list of parts");
    const from = end.getUint32(at + 16, true);
    const list = await viewOf(file, from, from + end.getUint32(at + 12, true));
    const parts = new Map<string, { isPacked: boolean; size: number; at: number }>();
    for (let p = 0; p + 46 <= list.byteLength && list.getUint32(p, true) === 0x02014b50; ) {
      const nameLength = list.getUint16(p + 28, true);
      const name = new TextDecoder().decode(new Uint8Array(list.buffer, p + 46, nameLength));
      parts.set(name.toLowerCase(), {
        isPacked: list.getUint16(p + 10, true) !== 0,
        size: list.getUint32(p + 20, true),
        at: list.getUint32(p + 42, true),
      });
      p += 46 + nameLength + list.getUint16(p + 30, true) + list.getUint16(p + 32, true);
    }
    return new Zip(file, parts);
  }

  has(name: string): boolean {
    return this.parts.has(name.toLowerCase());
  }

  async xml(name: string): Promise<Document> {
    const { text, isCut } = await this.unpacked(name, this.left);
    if (isCut) throw new TooLong();
    return parsed(text, name);
  }

  /** A sheet, or its first rows when it is very long. */
  async sheet(name: string): Promise<{ sheet: Document; isCut: boolean }> {
    const { text, isCut } = await this.unpacked(name, Math.min(this.left, MOST_OF_SHEET));
    if (!isCut) return { sheet: parsed(text, name), isCut };
    const space = /<(\w+:)?worksheet[\s>]/.exec(text)?.[1] ?? "";
    const end = `</${space}row>`;
    const at = text.lastIndexOf(end);
    const rows = `${text.slice(0, at + end.length)}</${space}sheetData></${space}worksheet>`;
    return { sheet: parsed(at < 0 ? "<worksheet/>" : rows, name), isCut };
  }

  private async unpacked(name: string, most: number): Promise<{ text: string; isCut: boolean }> {
    const part = this.parts.get(name.toLowerCase());
    if (!part) throw new Error(`no ${name}`);
    const head = await viewOf(this.file, part.at, part.at + 30);
    const from = part.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
    const end = Math.min(from + part.size, this.file.size);
    const { file } = this;
    let at = from;
    const stream = new ReadableStream<BufferSource>({
      async pull(to) {
        if (at >= end) return to.close();
        // Not more than is wanted: the first rows of a sheet can be enough.
        to.enqueue(new Uint8Array(await file.slice(at, Math.min(at + PIECE, end)).arrayBuffer()));
        at += PIECE;
      },
    });
    const reader = (
      part.isPacked ? stream.pipeThrough(new DecompressionStream("deflate-raw")) : stream
    ).getReader() as ReadableStreamDefaultReader<Uint8Array<ArrayBuffer>>;
    let decoder: TextDecoder | null = null;
    let text = "";
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > most) {
        reader.cancel().catch(() => {});
        this.left = Math.max(0, this.left - most);
        return { text, isCut: true };
      }
      decoder ??= new TextDecoder(encodingOf(value));
      text += decoder.decode(value, { stream: true });
    }
    this.left -= size;
    return { text: text + (decoder?.decode() ?? ""), isCut: false };
  }

  /** What a part points to, by the name it has for it. Of the whole file with "". */
  async linksOf(part: string): Promise<Map<string, Link>> {
    const folder = part.slice(0, part.lastIndexOf("/") + 1);
    const name = `${folder}_rels/${part.slice(folder.length)}.rels`;
    if (!this.has(name)) return new Map();
    return new Map(
      all(await this.xml(name), "Relationship").map((link) => {
        const isOutside = link.getAttribute("TargetMode") === "External";
        const target = link.getAttribute("Target") ?? "";
        return [
          link.getAttribute("Id") ?? "",
          {
            type: link.getAttribute("Type")?.split("/").at(-1) ?? "",
            target: isOutside ? target : inFolder(folder, target),
            isOutside,
          },
        ];
      }),
    );
  }

  /** The one part of a kind that this one points to. */
  async linked(links: ReadonlyMap<string, Link>, type: string): Promise<Document | null> {
    const link = [...links.values()].find((one) => one.type === type && !one.isOutside);
    return link && this.has(link.target) ? this.xml(link.target) : null;
  }
}

const viewOf = async (file: Blob, from: number, to: number) =>
  new DataView(await file.slice(from, to).arrayBuffer());

function inFolder(folder: string, target: string): string {
  const path: string[] = [];
  for (const step of (target.startsWith("/") ? target : folder + target).split("/"))
    if (step === "..") path.pop();
    else if (step !== "" && step !== ".") path.push(step);
  return path.join("/");
}

// --- XML ---

function parsed(text: string, name: string): Document {
  const xml = new DOMParser().parseFromString(text, "application/xml");
  if (xml.getElementsByTagName("parsererror").length > 0) throw new Error(`${name} is damaged`);
  return xml;
}

const all = (from: Document | Element, name: string): Element[] => [
  ...from.getElementsByTagNameNS("*", name),
];
const childrenOf = (from: Element, name: string): Element[] =>
  [...from.children].filter(({ localName }) => localName === name);
/** `w:val`, whichever letters stand for its namespace. */
const attribute = (from: Element | undefined, name: string): string | null =>
  [...(from?.attributes ?? [])].find(({ localName }) => localName === name)?.value ?? null;
/** `r:id`, which can stand beside an `id` of its own. */
const linkIn = (from: Element, links: ReadonlyMap<string, Link>): Link | undefined => {
  const id = [...from.attributes].find((one) => one.localName === "id" && one.namespaceURI !== null);
  return id && links.get(id.value);
};
const isOn = (value: string | null): boolean => value === "1" || value === "true";

const withAddress = (text: string, address: string | undefined): string =>
  !address || text.includes(address) ? text : `${text} (${address})`.trim();

// --- Excel ---

async function workbookText(zip: Zip, main: string, book: Element, longest: number): Promise<OfficeText> {
  const links = await zip.linksOf(main);
  const strings = await zip.linked(links, "sharedStrings");
  const shared = strings ? all(strings, "si").map(stringIn) : [];
  const styles = await zip.linked(links, "styles");
  const read: Reading = {
    shared,
    formats: styles ? formatsIn(styles) : [],
    from1904: isOn(attribute(all(book, "workbookPr")[0], "date1904")),
  };
  const sheets = all(book, "sheet").map((sheet) => {
    const isHidden = (sheet.getAttribute("state") ?? "visible") !== "visible";
    return {
      name: `${sheet.getAttribute("name") ?? ""}${isHidden ? " (hidden)" : ""}`,
      part: linkIn(sheet, links)?.target,
    };
  });
  let text = [
    "(The cells of an Excel file, each row after its number. Formulas, charts, pictures and comments are left out.)",
    `Sheets: ${sheets.map(({ name }) => name).join(", ")}`,
  ].join("\n");
  let isCut = false;
  for (const { name, part } of sheets) {
    if (text.length > longest) break;
    const cells = part && zip.has(part) ? await sheetText(zip, part, read, longest) : null;
    text += `\n\n# ${name}\n${cells?.text || "(no cells)"}`;
    if (!cells?.isCut) continue;
    isCut = true;
    text += "\n… (cut here: this sheet is longer)";
  }
  return { text, isCut };
}

interface Reading {
  shared: readonly string[];
  /** Of each style, how it writes a number. */
  formats: readonly Format[];
  from1904: boolean;
}

async function sheetText(zip: Zip, part: string, read: Reading, longest: number): Promise<OfficeText> {
  const { sheet, isCut: isLong } = await zip.sheet(part);
  const links = await zip.linksOf(part);
  const addresses = new Map(
    all(sheet, "hyperlink").flatMap((one) => {
      const link = linkIn(one, links);
      if (!link?.isOutside) return [];
      const place = one.getAttribute("location");
      // Of cells that are made one, the first has the words.
      const [cell = ""] = (one.getAttribute("ref") ?? "").split(":");
      return [[cell, place ? `${link.target}#${place}` : link.target] as const];
    }),
  );
  const rows: { at: number; cells: Map<number, string> }[] = [];
  const used = new Set<number>();
  let isCut = isLong;
  let length = 0;
  let at = 0;
  for (const row of all(sheet, "row")) {
    // Each row also has a comma for each column.
    if (length + rows.length * used.size > longest) {
      isCut = true;
      break;
    }
    at = Number(row.getAttribute("r") ?? at + 1);
    const cells = new Map<number, string>();
    let column = 0;
    for (const cell of childrenOf(row, "c")) {
      const ref = cell.getAttribute("r");
      column = ref ? numberOf(ref) : column + 1;
      if (!(column >= 1 && column <= LAST_COLUMN)) throw new Error(`no column ${ref}`);
      const text = withAddress(cellText(cell, read), addresses.get(ref ?? `${lettersOf(column)}${at}`));
      if (text === "") continue;
      cells.set(column, text);
      used.add(column);
      length += text.length;
    }
    if (cells.size > 0) rows.push({ at, cells });
  }
  if (rows.length === 0) return { text: "", isCut };
  const columns = [...used].sort((a, b) => a - b);
  const text = [
    ["row", ...columns.map(lettersOf)].join(","),
    ...rows.map((row) => [row.at, ...columns.map((c) => inCsv(row.cells.get(c) ?? ""))].join(",")),
  ].join("\n");
  return { text, isCut };
}

const inCsv = (text: string): string => (/[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);

/** XFD, the last one Excel has. */
const LAST_COLUMN = 16_384;
/** B12 is in column 2. */
const numberOf = (ref: string): number =>
  [...ref.replace(/[^A-Z]/gi, "").toUpperCase()].reduce((sum, c) => sum * 26 + c.charCodeAt(0) - 64, 0);
function lettersOf(column: number): string {
  let letters = "";
  for (let left = column; left > 0; left = Math.floor((left - 1) / 26))
    letters = String.fromCharCode(65 + ((left - 1) % 26)) + letters;
  return letters;
}

/** Without how the letters of another script are said, which stands beside them. */
const stringIn = (of: Element): string =>
  unescaped(
    all(of, "t")
      .filter((t) => t.parentElement?.localName !== "rPh")
      .map((t) => t.textContent)
      .join(""),
  );
/** Excel writes the end of a line from Windows as _x000D_. */
const unescaped = (text: string): string =>
  text
    .replace(/_x([0-9a-f]{4})_/gi, (_, code: string) => String.fromCharCode(Number.parseInt(code, 16)))
    .replace(/\r\n?/g, "\n");

function cellText(cell: Element, { shared, formats, from1904 }: Reading): string {
  const type = cell.getAttribute("t") ?? "n";
  if (type === "inlineStr") return stringIn(cell);
  const formula = childrenOf(cell, "f")[0]?.textContent ?? "";
  const value = childrenOf(cell, "v")[0]?.textContent ?? "";
  // Written by a program that doesn't count: what it says is not known before Excel has opened it.
  if (value === "") return formula === "" || type === "str" ? "" : `=${formula}`;
  if (type === "s") return shared[Number(value)] ?? "";
  if (type === "b") return value === "1" ? "TRUE" : "FALSE";
  if (type === "n") return numberText(value, formats[Number(cell.getAttribute("s") ?? 0)], from1904);
  return withAddress(unescaped(value), /^HYPERLINK\("([^"]+)"/i.exec(formula)?.[1]);
}

type Kind = "number" | "percent" | "date" | "time" | "date and time" | "date or time" | "hours";
interface Format {
  kind: Kind;
  /** How it is written, when Excel doesn't know it by number. */
  code?: string;
}

/** Those that Excel knows by number, without saying how they are written. */
const OWN_FORMATS: [from: number, to: number, Kind][] = [
  [9, 10, "percent"],
  [14, 17, "date"],
  [18, 21, "time"],
  [22, 22, "date and time"],
  [27, 31, "date"],
  [32, 33, "time"],
  // A time in Chinese and a date in Japanese, and the file doesn't say which.
  [34, 35, "date or time"],
  [36, 36, "date"],
  [45, 45, "time"],
  [46, 46, "hours"],
  [47, 47, "time"],
  [50, 54, "date"],
  [55, 56, "date or time"],
  [57, 58, "date"],
];

function formatsIn(styles: Document): Format[] {
  // Others, with numbers of their own, are in the looks of tables and of cells that meet a condition.
  const [list] = childrenOf(styles.documentElement, "numFmts");
  const named = new Map(
    (list ? childrenOf(list, "numFmt") : []).map((one): [number, Format] => {
      const code = one.getAttribute("formatCode") ?? "";
      return [Number(one.getAttribute("numFmtId")), { kind: kindOf(code), code }];
    }),
  );
  const [cells] = all(styles, "cellXfs");
  return (cells ? childrenOf(cells, "xf") : []).map((xf) => {
    const id = Number(xf.getAttribute("numFmtId") ?? 0);
    const own = OWN_FORMATS.find(([from, to]) => id >= from && id <= to);
    return named.get(id) ?? { kind: own?.[2] ?? "number" };
  });
}

function kindOf(code: string): Kind {
  // For numbers above zero, without what stands there as it is.
  const first = code.replace(/"[^"]*"|\\.|_.|\*./g, "").split(";")[0] ?? "";
  if (/\[[hms]+\]/i.test(first)) return "hours";
  const letters = first.replace(/\[[^\]]*\]/g, "");
  const hasTime = /[hs]/i.test(letters);
  if (/[yd]/i.test(letters) || (/m/i.test(letters) && !hasTime)) return hasTime ? "date and time" : "date";
  if (hasTime) return "time";
  return letters.includes("%") ? "percent" : "number";
}

/** As many digits as Excel keeps: what comes after them is how computers count. */
const plain = (value: number): string => String(Number(value.toPrecision(15)));

/** The signs in a format: those that stand for digits, and those that are written as they are. */
const signsIn = (code: string): { sign: string; isDigit: boolean }[] =>
  [...code.matchAll(/"([^"]*)"|\\(.)|\[\$([^\]-]*)[^\]]*\]|\[[^\]]*\]|[_*].|([0#?.,])|(.)/g)].map(
    ([, quoted, escaped, currency, digit, other]) => ({
      sign: quoted ?? escaped ?? currency ?? digit ?? other ?? "",
      isDigit: digit !== undefined,
    }),
  );

/** With its currency, its unit and the zeros before it, but with all of its digits. */
function withSigns(value: number, code: string): string {
  // Such as a kind of its own for large numbers, or parts of a whole.
  if (/\[[<>=]/.test(code) || /[0#?]\s*(?:E[+-]|\/)/i.test(code)) return plain(value);
  const parts = code.replace(/General/gi, "#").match(/(?:"[^"]*"|\\.|[^;"\\])+/g) ?? [];
  const own = value < 0 ? parts[1] : value === 0 ? parts[2] : undefined;
  const words = signsIn(own ?? parts[0] ?? "");
  // Such as "Yes" for 1.
  if (words.length > 0 && !words.some(({ isDigit }) => isDigit))
    return (
      words
        .map(({ sign }) => sign)
        .join("")
        .trim() || plain(value)
    );
  const signs = signsIn(parts[0] ?? "");
  const first = signs.findIndex(({ isDigit }) => isDigit);
  const last = signs.findLastIndex(({ isDigit }) => isDigit);
  if (first < 0) return plain(value);
  const written = (some: typeof signs) => some.map(({ sign }) => sign).join("");
  const digits = signs.slice(first, last + 1);
  const pattern = written(digits);
  const thousands = /,*$/.exec(pattern)?.[0].length ?? 0;
  let text = plain(Math.abs(value) / 1000 ** thousands);
  if (/^\d+$/.test(text) && !/[.,]/.test(pattern)) {
    text = text.padStart(digits.filter(({ sign, isDigit }) => isDigit && sign === "0").length, "0");
    // Such as the lines in a phone number.
    if (digits.some(({ isDigit }) => !isDigit)) {
      let left = text;
      let spread = "";
      for (const { sign, isDigit } of digits.toReversed()) {
        if (left === "") break;
        spread = (isDigit ? left.slice(-1) : sign) + spread;
        if (isDigit) left = left.slice(0, -1);
      }
      text = left + spread;
    }
  }
  return `${value < 0 ? "-" : ""}${written(signs.slice(0, first))}${text}${written(signs.slice(last + 1))}`.trim();
}

function numberText(written: string, { kind, code }: Format = { kind: "number" }, from1904: boolean): string {
  const value = Number(written);
  if (!Number.isFinite(value)) return written;
  if (kind === "percent") return `${plain(value * 100)}%`;
  if (kind === "number") return code ? withSigns(value, code) : plain(value);
  // Days since the end of 1899, up to the year 9999.
  if (value < 0 || value >= 2_958_466) return plain(value);
  const seconds = Math.round(value * 86_400);
  const two = (n: number) => String(Math.floor(n)).padStart(2, "0");
  const clock = (hours: number) =>
    `${two(hours)}:${two((seconds / 60) % 60)}${seconds % 60 ? `:${two(seconds % 60)}` : ""}`;
  if (kind === "hours") return clock(seconds / 3600);
  const time = clock((seconds / 3600) % 24);
  if (kind === "time" || (kind === "date or time" && value < 1)) return time;
  // Excel has a 29 February 1900, which never was.
  // A day is not over before midnight, however little is missing.
  const isDay = kind === "date" || (kind === "date or time" && Number.isInteger(value));
  const days = Math.floor(isDay ? value : seconds / 86_400) + (from1904 ? 1462 : value < 60 ? 1 : 0);
  const day = new Date(Date.UTC(1899, 11, 30 + days)).toISOString().slice(0, 10);
  return isDay ? day : `${day} ${time}`;
}

// --- Word and PowerPoint, which name a paragraph, a table and its rows the same ---

interface Look {
  links: ReadonlyMap<string, Link>;
  /** The words of each drawing of Office's own, such as a chart of who works for whom. */
  drawings: ReadonlyMap<string, string[]>;
  /** What stands before a paragraph, such as "# ". */
  before?: (paragraph: Element) => string;
}

async function lookOf(zip: Zip, links: ReadonlyMap<string, Link>): Promise<Look> {
  const look = { links, drawings: new Map<string, string[]>() };
  for (const [id, { type, target }] of links)
    if (type === "diagramData" && zip.has(target))
      look.drawings.set(id, linesOf((await zip.xml(target)).documentElement, look));
  return look;
}
const drawnIn = (one: Element, { drawings }: Look): string[] =>
  one.localName === "relIds" ? (drawings.get(attribute(one, "dm") ?? "") ?? []) : [];

/** What was taken out, what is there twice, for older programs or to say how it sounds, and how things look. */
const isLeftOut = ({ localName }: Element): boolean => /^(?:del|moveFrom|Fallback|rt|\w*Pr)$/.test(localName);

function linesOf(from: Element, look: Look): string[] {
  return [...from.children].flatMap((one) => {
    if (isLeftOut(one)) return [];
    if (one.localName === "p") {
      const text = wordsOf(one, look).trim();
      return text === "" ? [] : [`${look.before?.(one) ?? ""}${text}`];
    }
    if (one.localName === "tbl") return tableLines(one, look);
    return [...drawnIn(one, look), ...linesOf(one, look)];
  });
}

function tableLines(table: Element, look: Look): string[] {
  const cellsIn = (row: Element) =>
    all(row, "tc").filter((cell) => closest(cell.parentElement, "tr") === row);
  const rows = all(table, "tr").filter((row) => closest(row, "tbl") === table);
  const inLine = (cell: Element) =>
    linesOf(cell, { ...look, before: undefined })
      .join(" ")
      .replace(/\s+/g, " ")
      .replaceAll("|", "\\|");
  // A cell in Word can be as wide as some of another row, and a row can begin further on.
  const wide = (of: Element, name: string) => {
    const [look] = [...of.children].filter(({ localName }) => localName === "tcPr" || localName === "trPr");
    const count = Number(attribute(look && childrenOf(look, name)[0], "val") ?? 0);
    return Math.min(Math.max(0, count), 63);
  };
  return rows.map((row) => {
    const cells = cellsIn(row).flatMap((cell) => [
      inLine(cell),
      ...Array<string>(Math.max(0, wide(cell, "gridSpan") - 1)).fill(""),
    ]);
    return `| ${[...Array<string>(wide(row, "gridBefore")).fill(""), ...cells].join(" | ")} |`;
  });
}
function closest(from: Element | null, name: string): Element | null {
  let one = from;
  while (one && one.localName !== name) one = one.parentElement;
  return one;
}

/** Boxes to tick and the like, which Word can write as letters of this font. */
const WINGDINGS: Record<string, string> = {
  "6F": "☐",
  A8: "☐",
  FD: "☒",
  FE: "☑",
  FB: "✗",
  FC: "✓",
  E0: "→",
};
const addressIn = (field: string | null | undefined) => /^\s*HYPERLINK\s+"([^"]+)"/i.exec(field ?? "")?.[1];

function wordsOf(from: Element, look: Look, fields: string[] = []): string {
  const within = (one: Element | undefined) => (one ? wordsOf(one, look, fields) : "");
  /** As one thing, also beside others. */
  const asOne = (words: string) => (words.length > 1 ? `(${words})` : words);
  return [...from.children]
    .map((one) => {
      const { localName } = one;
      if (isLeftOut(one)) return "";
      if (localName === "t") return one.textContent;
      if (localName === "tab") return "\t";
      if (localName === "br" || localName === "cr") return "\n";
      if (localName === "noBreakHyphen") return "-";
      if (localName === "sym")
        return attribute(one, "font") === "Wingdings"
          ? (WINGDINGS[attribute(one, "char")?.slice(-2).toUpperCase() ?? ""] ?? "")
          : "";
      // In a box that stands beside this paragraph.
      if (localName === "txbxContent") return `\n${linesOf(one, look).join("\n")}\n`;
      if (localName === "relIds") return `\n${drawnIn(one, look).join("\n")}\n`;
      // A field: what it does, and after that what it says.
      if (localName === "instrText") {
        if (fields.length > 0) fields.push(`${fields.pop()}${one.textContent}`);
        return "";
      }
      if (localName === "fldChar") {
        const type = attribute(one, "fldCharType");
        if (type === "begin") fields.push("");
        const address = type === "end" ? addressIn(fields.pop()) : undefined;
        return address ? ` (${address})` : "";
      }
      if (localName === "fldSimple") return withAddress(within(one), addressIn(attribute(one, "instr")));
      // Mathematics.
      if (localName === "f")
        return ["num", "den"].map((name) => asOne(within(childrenOf(one, name)[0]))).join("/");
      if (localName === "sup" || localName === "sub") {
        const words = within(one);
        return words && `${localName === "sup" ? "^" : "_"}${asOne(words)}`;
      }
      if (localName === "rad") return `√${asOne(within(childrenOf(one, "e")[0]))}`;
      if (localName === "d") return `(${within(one)})`;
      const words = within(one);
      if (localName === "hyperlink") {
        const link = linkIn(one, look.links);
        return withAddress(words, link?.isOutside ? link.target : undefined);
      }
      if (localName !== "r" && localName !== "fld") return words;
      const [style] = childrenOf(one, "rPr");
      if (!style) return words;
      const isRaised =
        attribute(childrenOf(style, "vertAlign")[0], "val") === "superscript" ||
        Number(style.getAttribute("baseline")) > 0;
      const [click] = childrenOf(style, "hlinkClick");
      const link = click && linkIn(click, look.links);
      // Not the letters of 1st.
      const said = isRaised && /^[-−+\d]+$/.test(words) ? `^${words}` : words;
      return withAddress(said, link?.isOutside ? link.target : undefined);
    })
    .join("");
}

async function documentText(zip: Zip, main: string, root: Element): Promise<string> {
  const links = await zip.linksOf(main);
  const styles = await zip.linked(links, "styles");
  const listed = (look: Element | undefined) => {
    const [list] = look ? childrenOf(look, "numPr") : [];
    if (!list) return null;
    // 0 takes a paragraph out of the list that its style puts it in.
    if (attribute(childrenOf(list, "numId")[0], "val") === "0") return "";
    return `${"  ".repeat(Math.min(8, Number(attribute(childrenOf(list, "ilvl")[0], "val") ?? 0)))}- `;
  };
  const marks = new Map(
    (styles ? all(styles, "style") : []).map((style) => {
      // "heading 1" in every language; only its id differs.
      const name = attribute(childrenOf(style, "name")[0], "val") ?? "";
      const level = /^heading ([1-6])$/i.exec(name)?.[1] ?? (/^title$/i.test(name) ? 1 : 0);
      const mark = level ? `${"#".repeat(Number(level))} ` : (listed(childrenOf(style, "pPr")[0]) ?? "");
      return [attribute(style, "styleId"), mark];
    }),
  );
  const before = (paragraph: Element) => {
    const [look] = childrenOf(paragraph, "pPr");
    const style = look && attribute(childrenOf(look, "pStyle")[0], "val");
    const own = style ? (marks.get(style) ?? "") : "";
    return own.startsWith("#") ? own : (listed(look) ?? own);
  };
  return [
    "(The words of a Word file. Pictures, charts, comments, footnotes, the numbers of lists and what is above and below each page are left out.)",
    ...linesOf(root, { ...(await lookOf(zip, links)), before }),
  ].join("\n");
}

async function slidesText(zip: Zip, main: string, root: Element, longest: number): Promise<string> {
  const links = await zip.linksOf(main);
  let text = "(The words of a PowerPoint file. Pictures, charts and comments are left out.)";
  for (const [at, id] of all(root, "sldId").entries()) {
    if (text.length > longest) break;
    const part = linkIn(id, links)?.target;
    if (!part || !zip.has(part)) continue;
    const slide = (await zip.xml(part)).documentElement;
    const beside = await zip.linksOf(part);
    const look = await lookOf(zip, beside);
    const notes = await zip.linked(beside, "notesSlide");
    const notesPart = [...beside.values()].find(({ type }) => type === "notesSlide")?.target;
    const besideNotes = notesPart ? await zip.linksOf(notesPart) : beside;
    // Beside the notes there are a small picture of the slide and its number.
    const said = (notes ? all(notes, "sp") : [])
      .filter((shape) => attribute(all(shape, "ph")[0], "type") === "body")
      .flatMap((shape) => linesOf(shape, { ...look, links: besideNotes }));
    text += [
      `\n\n# Slide ${at + 1}${slide.getAttribute("show") === "0" ? " (hidden)" : ""}`,
      ...linesOf(slide, look),
      ...(said.length > 0 ? ["Notes:", ...said] : []),
    ].join("\n");
  }
  return text;
}
