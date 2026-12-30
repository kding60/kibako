import { parseNote, parseTypeFile, setSection, type VaultType } from "@core/vault";
import { describe, expect, it } from "vitest";
import { headingGone } from "../src/heading-gone.ts";

const type = parseTypeFile(
  "plan",
  "```yaml\nname: Plans\nfolder: plans\nsections:\n  About: text\n  Next: { type: tasks, remind: true }\n  Log: log\n```",
).type as VaultType;
const sources = (text: string) => parseNote(type, text, { fileName: "A" }).source;
const WAS =
  "---\nkibako: plan\n---\n## About\nx\n\n## Next\n- [ ] a (due 2026-12-30)\n\n## Log\n- 2026-12-01: b\n\n## Mine\ny\n";
/** After a section was written over, as the page does it. */
const said = (key: string, words: string) => {
  const field = Object.keys(sources(WAS)).find((f) => f.startsWith(`data.${key}`)) ?? "";
  const result = setSection(type, WAS, field.slice(5), sources(WAS)[field] ?? "", words);
  if (!result.ok) throw new Error(result.message);
  return headingGone(type, field, `data.${result.field}`, sources(result.text));
};

describe("headingGone", () => {
  it.each([
    ["renamed", "## Later\n- [ ] a (due 2026-12-30)"],
    ["renamed and written over", "## Later\n- [ ] b (due 2026-12-31)"],
  ])("says that dates no longer remind when their list is %s", (_, words) =>
    expect(said("next", words)).toMatch(/“Next” is not called that.*no longer remind/),
  );
  it("says that a section is the person's own now", () =>
    expect(said("about", "## Story\nx")).toMatch(/“About” is not called that.*of your own/));
  it.each([
    ["a list that was emptied over a new heading", "next", "## Next\n\n## More\nz"],
    ["other words", "next", "## Next\n- [ ] b"],
    ["a list that can't be read any more", "next", "## Next\n- [ ] b\n\nand\n\n> c"],
    ["another heading for one's own", "extra", "## Yours\ny"],
    ["a heading of one's own under it", "about", "## About\nx\n\n## More\nz"],
    ["a heading of one's own above it", "about", "## More\nz\n\n## About\nx"],
    ["a section that was taken out", "about", ""],
    ["the same heading in other letters", "next", "## next\n- [ ] a (due 2026-12-30)"],
  ])("says nothing about %s", (_, key, words) => expect(said(key, words)).toBeNull());
});
