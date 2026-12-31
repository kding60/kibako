// @vitest-environment jsdom
// What can be attached to a question, and what Claude gets of it.
import { describe, expect, it } from "vitest";
import {
  type Attached,
  attachedFrom,
  checkRoom,
  contentOf,
  LONGEST_TEXT,
  MOST_FILES,
  nameFor,
  pastedFiles,
  thatFit,
} from "../src/ask/files.ts";

const drawn = async () => new Blob(["drawn"], { type: "image/webp" });
const from = (parts: BlobPart[], name: string, type = "") =>
  attachedFrom(new File(parts, name, { type }), name, drawn);

describe("attached files", () => {
  it("are known by what is in them, and go as Claude reads them", async () => {
    expect(await contentOf(await from(["x"], "Pie.jpg", "image/jpeg"))).toEqual({
      block: { type: "image", source: { type: "base64", media_type: "image/webp", data: btoa("drawn") } },
    });
    // Whatever it is called.
    expect(await contentOf(await from(["%PDF-1.7"], "Menu"))).toEqual({
      block: {
        type: "document",
        title: "Menu",
        source: { type: "base64", media_type: "application/pdf", data: btoa("%PDF-1.7") },
      },
    });
    expect(await contentOf(await from(["crème"], "a.txt"))).toEqual({ text: "crème" });
    // Some programs write something before it, and a text can be about PDFs.
    expect((await from([new Uint8Array([0xff, 0]), "\n%PDF-1.7"], "Menu")).kind).toBe("pdf");
    expect((await from(["# PDFs\nThey begin with %PDF-1.7."], "format.md")).kind).toBe("text");
  });

  it("say why they can't be added", async () => {
    await expect(from([new Uint8Array([80, 75, 3, 4, 0, 0])], "Costs.xlsx")).rejects.toThrow(
      "“Costs.xlsx” can’t be added: only pictures, PDFs and text files can be read.",
    );
    await expect(from([new Uint8Array([0xff, 0xfe, 0x41])], "odd.txt")).rejects.toThrow("Save it as a PDF");
    // Named by what it is, though the system gives no type for it.
    const heic = new File(["x"], "IMG_1.HEIC");
    await expect(attachedFrom(heic, heic.name, async () => null)).rejects.toThrow("Save it as a JPEG or PNG");
  });

  it("only the start of a long text goes, also when it is cut in the middle of a letter", async () => {
    expect((await from(["a".repeat(LONGEST_TEXT)], "a.txt")).isPart).toBe(false);
    const long = await from([`a${"é".repeat(LONGEST_TEXT * 3)}`], "a.txt");
    expect(long.isPart).toBe(true);
    expect(await contentOf(long)).toMatchObject({ text: expect.stringMatching(/^aé+$/) });
  });

  it("are no more than fit in a question", async () => {
    const big = { id: "1", kind: "pdf", isPart: false, file: { size: 11_000_000 } as Blob } as const;
    const one: Attached = { ...big, name: "Menu.pdf" };
    checkRoom([], one);
    expect(() => checkRoom([one], one)).toThrow("20 MB is the most");
    const text: Attached = { ...one, kind: "text", file: { size: 700_000 } as Blob };
    checkRoom([{ ...one, file: text.file }], text);
    expect(() => checkRoom([text], text)).toThrow("more text than fits");
    const small: Attached = { ...one, file: new Blob(["x"]) };
    expect(() => checkRoom(Array(MOST_FILES).fill(small), small)).toThrow("20 files are the most");
    const named = (id: string): Attached => ({ ...one, id, file: { size: 9_000_000 } as Blob });
    expect(thatFit([named("a"), named("b")], [named("c")]).map(({ id }) => id)).toEqual(["b"]);
  });

  it("a pasted picture gets a name, and words with a picture of them stay words", () => {
    const picture = new File(["x"], "image.png");
    expect(nameFor(picture, [])).toBe("Pasted picture");
    expect(nameFor(picture, [{ name: "Pasted picture" } as Attached])).toBe("Pasted picture 2");
    const pasted = (text: string, file = picture) =>
      pastedFiles({ files: [file] as unknown as FileList, getData: () => text });
    expect(pasted("")).toEqual([picture]);
    expect(pasted("a\tb")).toEqual([]);
    const file = new File(["x"], "Menu.pdf");
    expect(pasted("Menu.pdf", file)).toEqual([file]);
  });
});
