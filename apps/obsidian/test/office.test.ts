// @vitest-environment jsdom
// What Claude gets of Word, Excel and PowerPoint files. The files are made here, as small as they can be.
import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { attachedFrom, contentOf, LONGEST_TEXT } from "../src/ask/files.ts";
import { officeText } from "../src/ask/office.ts";

/** A zip file, each second part packed and all long ones, except what is given as bytes. */
function zipOf(parts: Record<string, string | Buffer>): File {
  const files: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const [n, [name, text]] of Object.entries(parts).entries()) {
    const isPacked = typeof text === "string" && (n % 2 === 1 || text.length > 1000);
    const data = isPacked ? deflateRawSync(text) : Buffer.from(text);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(isPacked ? 8 : 0, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(at, 42);
    files.push(head, Buffer.from(name), data);
    list.push(entry, Buffer.from(name));
    at += 30 + name.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt32LE(Buffer.concat(list).length, 12);
  end.writeUInt32LE(at, 16);
  return new File([new Uint8Array(Buffer.concat([...files, ...list, end]))], "a");
}

const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const links = (...of: [id: string, type: string, target: string][]) =>
  `<Relationships>${of
    .map(
      ([id, type, target]) =>
        `<Relationship Id="${id}" Type="${R}/${type}" Target="${target}"${/^https?:/.test(target) ? ' TargetMode="External"' : ""}/>`,
    )
    .join("")}</Relationships>`;
const textOf = async (parts: Record<string, string | Buffer>) =>
  (await officeText(zipOf(parts), LONGEST_TEXT))?.text ?? "";

/** More ways to write a number, from the eighth style on. */
const CODES = [
  '"$"#,##0.00_);[Red]\\("$"#,##0.00\\)',
  "#,##0.00\\ [$€-407]",
  "00000",
  '"Yes";"Yes";"No"',
  '0.0,,"M"',
  "\\(000\\)\\ 000\\-0000",
  '_(* #,##0_);_(* \\(#,##0\\);_(* "-"??_);_(@_)',
  "0.00E+00",
];
const workbook = (sheet: string, more = "", book = "") => ({
  "_rels/.rels": links(["r1", "officeDocument", "/xl/workbook.xml"]),
  "xl/workbook.xml": `<x:workbook xmlns:x="x" xmlns:r="${R}">${book}<x:sheets>
    <x:sheet name="Runs" sheetId="1" r:id="r1"/><x:sheet name="Old" state="hidden" sheetId="2" r:id="r2"/>
  </x:sheets></x:workbook>`,
  "xl/_rels/workbook.xml.rels": links(
    ["r1", "worksheet", "worksheets/sheet1.xml"],
    ["r2", "worksheet", "worksheets/sheet2.xml"],
    ["r3", "sharedStrings", "sharedStrings.xml"],
    ["r4", "styles", "styles.xml"],
  ),
  "xl/sharedStrings.xml": `<sst><si><t>day, "first"</t></si><si><r><t>two_x000D_
</t></r><r><t>parts</t></r><rPh><t>no</t></rPh></si></sst>`,
  "xl/styles.xml": `<styleSheet><numFmts>
      <numFmt numFmtId="164" formatCode="0.0%"/><numFmt numFmtId="165" formatCode="yyyy\\-mm\\-dd hh:mm"/>
      <numFmt numFmtId="166" formatCode="0.0 &quot;days&quot;;[Red]\\-0.0"/><numFmt numFmtId="167" formatCode="[h]:mm"/>
      ${CODES.map((code, n) => `<numFmt numFmtId="${200 + n}" formatCode="${code.replaceAll('"', "&quot;")}"/>`).join("")}
    </numFmts><dxfs><dxf><numFmt numFmtId="14" formatCode="0.00%"/></dxf></dxfs><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs>
    <cellXfs>${[0, 14, 164, 165, 166, 167, 20, ...CODES.map((_, n) => 200 + n)].map((id) => `<xf numFmtId="${id}"/>`).join("")}</cellXfs></styleSheet>`,
  "xl/worksheets/sheet1.xml": `<worksheet xmlns:r="${R}"><sheetData>${sheet}</sheetData>${more}</worksheet>`,
  "xl/worksheets/_rels/sheet1.xml.rels": links(["r1", "hyperlink", "https://example.com/a"]),
  "xl/worksheets/sheet2.xml": "<worksheet><sheetData/></worksheet>",
});

describe("an Excel file", () => {
  it("goes as its cells, each with its place", async () => {
    const text = await textOf(
      workbook(
        `<row r="2"><c r="B2" t="s"><v>0</v></c><c r="C2"/><c r="AA2" t="s"><v>1</v></c></row>
         <row r="5"><c r="B5" t="b"><v>1</v></c><c r="AA5" t="inlineStr"><is><t>site</t></is></c></row>`,
        '<hyperlinks><hyperlink ref="AA5:AB5" r:id="r1" location="part"/></hyperlinks>',
      ),
    );
    expect(text.split("\n").slice(1)).toEqual([
      "Sheets: Runs, Old (hidden)",
      "",
      "# Runs",
      "row,B,AA",
      '2,"day, ""first""","two',
      'parts"',
      "5,TRUE,site (https://example.com/a#part)",
      "",
      "# Old (hidden)",
      "(no cells)",
    ]);
  });

  it("says numbers as the sheet shows them", async () => {
    const said = async (style: number, value: number, book = "") => {
      const cell = `<row><c s="${style}"><v>${value}</v></c></row>`;
      return (await textOf(workbook(cell, "", book))).split("\n")[5];
    };
    expect(await said(0, 0.1 + 0.2)).toBe("1,0.3");
    expect(await said(1, 46381)).toBe("1,2026-12-25");
    expect(await said(1, 1)).toBe("1,1900-01-01");
    expect(await said(1, 44919, '<x:workbookPr date1904="1"/>')).toBe("1,2026-12-25");
    expect(await said(2, 0.125)).toBe("1,12.5%");
    expect(await said(3, 46381.5)).toBe("1,2026-12-25 12:00");
    expect(await said(4, 3.5)).toBe("1,3.5 days");
    expect(await said(5, 1.5)).toBe("1,36:00");
    expect(await said(6, 0.75)).toBe("1,18:00");
    expect(await said(7, 185000)).toBe("1,$185000");
    expect(await said(7, -5.5)).toBe("1,-$5.5");
    expect(await said(8, 1200.5)).toBe("1,1200.5 €");
    expect(await said(9, 2139)).toBe("1,02139");
    expect(await said(10, 1)).toBe("1,Yes");
    expect(await said(10, 0)).toBe("1,No");
    expect(await said(11, 2_500_000)).toBe("1,2.5M");
    expect(await said(12, 4085550123)).toBe("1,(408) 555-0123");
    expect(await said(13, 0)).toBe("1,0");
    expect(await said(13, -3)).toBe("1,-3");
    expect(await said(14, 1200)).toBe("1,1200");
  });

  it("reads a day until midnight, and what is a time in one language and a date in another", async () => {
    const said = async (format: number, value: number) => {
      const parts = workbook(`<row><c s="0"><v>${value}</v></c></row>`);
      const styles = `<styleSheet><cellXfs><xf numFmtId="${format}"/></cellXfs></styleSheet>`;
      return (await textOf({ ...parts, "xl/styles.xml": styles })).split("\n")[5];
    };
    expect(await said(14, 46381.999999)).toBe("1,2026-12-25");
    for (const format of [34, 35, 55, 56]) {
      expect(await said(format, 0.5)).toBe("1,12:00");
      expect(await said(format, 46381)).toBe("1,2026-12-25");
      expect(await said(format, 46381.5)).toBe("1,2026-12-25 12:00");
    }
  });

  it("finds the address of a cell that doesn't say its place, and refuses a place that can't be", async () => {
    const link = '<hyperlinks><hyperlink ref="B1" r:id="r1"/></hyperlinks>';
    const cells = '<row><c><v>1</v></c><c t="str"><v>site</v></c></row>';
    expect(await textOf(workbook(cells, link))).toContain("\n1,1,site (https://example.com/a)\n");
    expect(await textOf(workbook('<row><c r="XFD1"><v>1</v></c></row>'))).toContain("row,XFD");
    for (const ref of ["XFE1", `${"Z".repeat(300)}1`, "1"])
      await expect(textOf(workbook(`<row><c r="${ref}"><v>1</v></c></row>`))).rejects.toThrow("no column");
  });

  it("reads parts in UTF-16, and no more of a long one than it needs", async () => {
    const parts = workbook('<row><c t="str"><v>é 箱</v></c></row>');
    const sheet = "xl/worksheets/sheet1.xml";
    for (const mark of ["", "\ufeff"])
      expect(await textOf({ ...parts, [sheet]: Buffer.from(mark + parts[sheet], "utf16le") })).toContain(
        "\n1,é 箱\n",
      );
    const row = `<row><c t="str"><v>${"a".repeat(1000)}</v></c></row>`;
    // Not packed, so that what is read of the file is what is read of the sheet.
    const long = Buffer.from(parts[sheet].replace(/<row>.*<\/row>/, row.repeat(14_000)));
    const file = zipOf({ ...parts, [sheet]: long });
    let read = 0;
    const slice = file.slice.bind(file);
    file.slice = (from = 0, to = file.size) => {
      read += Math.min(to, file.size) - from;
      return slice(from, to);
    };
    expect((await officeText(file, LONGEST_TEXT))?.isCut).toBe(true);
    expect(read).toBeLessThan(11_000_000);
    expect(file.size).toBeGreaterThan(14_000_000);
  });

  it("keeps the address in a formula, and a formula that was never counted", async () => {
    const cells = `<row><c t="str"><f>HYPERLINK("https://example.com/b", "Jobs")</f><v>Jobs</v></c>
      <c><f>SUM(A2:A3)</f></c><c><f>1+1</f><v>2</v></c></row>`;
    expect(await textOf(workbook(cells))).toContain("\n1,Jobs (https://example.com/b),=SUM(A2:A3),2\n");
  });

  it("is attached as text, of which only the start goes when it is long", async () => {
    const row = `<row><c t="str"><v>${"a".repeat(1000)}</v></c></row>`;
    const long = await attachedFrom(zipOf(workbook(row.repeat(300))), "Costs.xlsx");
    expect(long).toMatchObject({ name: "Costs.xlsx", kind: "text", isPart: true });
    const short = await attachedFrom(zipOf(workbook(row)), "Costs.xlsx");
    expect(short.isPart).toBe(false);
    expect(await contentOf(short)).toMatchObject({ text: expect.stringContaining("# Runs\nrow,A\n1,aaa") });
  });
});

describe("a Word file", () => {
  it("goes as its words, headings, lists and tables", async () => {
    const p = (words: string, look = "") => `<w:p><w:pPr>${look}</w:pPr>${words}</w:p>`;
    const r = (words: string) => `<w:r><w:t>${words}</w:t></w:r>`;
    const cell = (...words: string[]) => `<w:tc>${words.map((one) => p(r(one))).join("")}</w:tc>`;
    const text = await textOf({
      "_rels/.rels": links(["r1", "officeDocument", "word/document2.xml"]),
      "word/document2.xml": `<w:document xmlns:w="w" xmlns:r="${R}" xmlns:mc="mc" xmlns:m="m"><w:body>
        ${p(r("My trip"), '<w:pStyle w:val="berschrift1"/>')}
        ${p(`${r("See ")}<w:hyperlink r:id="r2">${r("the site")}</w:hyperlink><w:del>${r("gone")}</w:del>`, '<w:tabs><w:tab w:val="left"/></w:tabs>')}
        ${p(r("milk"), '<w:pStyle w:val="Liste"/>')}${p(r("eggs"), "<w:numPr/>")}${p("")}
        ${p(r("out"), '<w:pStyle w:val="Liste"/><w:numPr><w:numId w:val="0"/></w:numPr>')}
        ${p(r("in"), '<w:numPr><w:ilvl w:val="1"/></w:numPr>')}
        ${p(`<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> HYPERLINK "https://example.com/b" </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${r("a field")}<w:r><w:fldChar w:fldCharType="end"/></w:r>`)}
        ${p(`<m:f><m:num>${r("1")}</m:num><m:den>${r("2")}</m:den></m:f>${r(" x")}<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:t>2</w:t></w:r><w:r><w:sym w:font="Wingdings" w:char="F0FE"/></w:r>`)}
        <w:tbl><w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>${p(r("both"))}</w:tc></w:tr><w:tr>${cell("a|b")}${cell("c", "d")}</w:tr><w:tr>${cell("1")}<w:tc><w:tbl><w:tr>${cell("in")}</w:tr></w:tbl></w:tc></w:tr></w:tbl>
        ${p(`<mc:AlternateContent><mc:Choice><w:txbxContent>${p(r("in a box"))}</w:txbxContent></mc:Choice><mc:Fallback>${r("again")}</mc:Fallback></mc:AlternateContent>`)}
      </w:body></w:document>`,
      "word/_rels/document2.xml.rels": links(
        ["r1", "styles", "styles.xml"],
        ["r2", "hyperlink", "https://example.com"],
      ),
      "word/styles.xml": `<w:styles xmlns:w="w"><w:style w:styleId="berschrift1"><w:name w:val="heading 1"/></w:style>
        <w:style w:styleId="Liste"><w:name w:val="List Bullet"/><w:pPr><w:numPr/></w:pPr></w:style></w:styles>`,
    });
    expect(text.split("\n").slice(1)).toEqual([
      "# My trip",
      "See the site (https://example.com)",
      "- milk",
      "- eggs",
      "out",
      "  - in",
      "a field (https://example.com/b)",
      "1/2 x^2☑",
      "| both |  |",
      "| a\\|b | c d |",
      "| 1 | \\| in \\| |",
      "in a box",
    ]);
  });
});

describe("a PowerPoint file", () => {
  it("goes as its slides in their order, with the notes", async () => {
    const shape = (words: string, type = "body") =>
      `<p:sp><p:nvPr><p:ph type="${type}"/></p:nvPr><p:txBody><a:p><a:r><a:t>${words}</a:t></a:r></a:p></p:txBody></p:sp>`;
    const slide = (shapes: string, more = "") =>
      `<p:sld xmlns:p="p" xmlns:a="a" ${more}><p:cSld>${shapes}</p:cSld></p:sld>`;
    const text = await textOf({
      "_rels/.rels": links(["r1", "officeDocument", "ppt/presentation.xml"]),
      "ppt/presentation.xml": `<p:presentation xmlns:p="p" xmlns:r="${R}"><p:sldIdLst><p:sldId id="256" r:id="r2"/><p:sldId id="257" r:id="r1"/></p:sldIdLst></p:presentation>`,
      "ppt/_rels/presentation.xml.rels": links(
        ["r1", "slide", "slides/slide1.xml"],
        ["r2", "slide", "slides/slide2.xml"],
      ),
      "ppt/slides/slide1.xml": slide(shape("Last"), 'show="0"'),
      "ppt/slides/slide2.xml": slide(
        `${shape("First", "title")}<p:sp><a:p><a:r><a:rPr><a:hlinkClick r:id="r2"/></a:rPr><a:t>our site</a:t></a:r></a:p></p:sp><d:relIds r:dm="r3"/>`,
        `xmlns:r="${R}" xmlns:d="d"`,
      ),
      "ppt/slides/_rels/slide2.xml.rels": links(
        ["r1", "notesSlide", "../notesSlides/notesSlide1.xml"],
        ["r2", "hyperlink", "https://example.com"],
        ["r3", "diagramData", "../diagrams/data1.xml"],
      ),
      "ppt/diagrams/data1.xml": `<d:dataModel xmlns:d="d" xmlns:a="a"><d:pt><d:t><a:p><a:r><a:t>Step one</a:t></a:r></a:p></d:t></d:pt></d:dataModel>`,
      "ppt/notesSlides/notesSlide1.xml": slide(shape("Say it slowly") + shape("1", "sldNum")),
    });
    expect(text.split("\n").slice(2)).toEqual([
      "# Slide 1",
      "First",
      "our site (https://example.com)",
      "Step one",
      "Notes:",
      "Say it slowly",
      "",
      "# Slide 2 (hidden)",
      "Last",
    ]);
  });
});

describe("other zip files", () => {
  it("are not taken for one", async () => {
    await expect(attachedFrom(zipOf({ "a.txt": "a" }), "a.zip")).rejects.toThrow("Save it as a PDF");
  });
});

describe("a file that is far larger than it looks", () => {
  it("is not unpacked past what can be read", async () => {
    const huge = " ".repeat(300_000_000);
    const parts = { ...workbook(""), "xl/sharedStrings.xml": `<sst>${huge}</sst>` };
    const file = zipOf(parts);
    let given = 0;
    const own = DecompressionStream;
    globalThis.DecompressionStream = class extends own {
      constructor(format: CompressionFormat) {
        super(format);
        const counted = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
          transform(chunk, to) {
            given += chunk.byteLength;
            to.enqueue(chunk);
          },
        });
        Object.defineProperty(this, "readable", { value: this.readable.pipeThrough(counted) });
      }
    };
    try {
      await expect(attachedFrom(file, "a.xlsx")).rejects.toThrow("there is too much in it");
    } finally {
      globalThis.DecompressionStream = own;
    }
    expect(given).toBeLessThan(100_000_000);
  });

  it("goes with its first rows when it is a sheet", async () => {
    const empty = `<row>${" ".repeat(100_000)}</row>`;
    const text = await officeText(
      zipOf(workbook(`<row><c><v>1</v></c></row>${empty.repeat(200)}`)),
      LONGEST_TEXT,
    );
    expect(text?.isCut).toBe(true);
    expect(text?.text).toContain("row,A\n1,1\n… (cut here");
  });

  it("is not filled up with empty cells", async () => {
    const row = (n: number) =>
      `<row r="${n}"><c r="${"ABCDEFGHIJ"[n % 10]}${"ABCDEFGHIJ"[Math.floor(n / 10) % 10]}${n}"><v>1</v></c></row>`;
    const rows = Array.from({ length: 20_000 }, (_, n) => row(n + 1)).join("");
    const text = await officeText(zipOf(workbook(rows)), LONGEST_TEXT);
    expect(text?.isCut).toBe(true);
    expect(text?.text.length).toBeLessThan(LONGEST_TEXT * 2);
  });
});
