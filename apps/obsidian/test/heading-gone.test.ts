import { parseNote, parseTypeFile, type VaultType } from "@core/vault";
import { describe, expect, it } from "vitest";
import { headingGone } from "../src/heading-gone.ts";

const type = parseTypeFile(
  "plan",
  "```yaml\nname: Plans\nfolder: plans\nsections:\n  About: text\n  Next: { type: tasks, remind: true }\n  Log: log\n```",
).type as VaultType;
const sources = (body: string) =>
  parseNote(type, `---\nkibako: plan\n---\n${body}`, { fileName: "A" }).source;
const WAS = "## About\nx\n\n## Next\n- [ ] a (due 2026-12-30)\n\n## Mine\ny\n";
const said = (from: string, to: string) => headingGone(type, sources(WAS), sources(WAS.replace(from, to)));

describe("headingGone", () => {
  it("says that dates no longer remind", () =>
    expect(said("## Next", "## Later")).toMatch(/“Next” is not called that.*no longer remind/));
  it("says that a section is the person's own now", () =>
    expect(said("## About", "## Story")).toMatch(/“About” is not called that.*of your own/));
  it.each([
    ["renamed to another of the type's", "## About\nx\n\n## Next", "## About"],
    ["left without a heading", "## About\nx\n\n## Next\n", ""],
  ])("says that dates no longer remind when they are %s", (_, from, to) =>
    expect(said(from, to)).toMatch(/“Next”.*no longer remind/),
  );
  it.each([
    ["a list that was emptied over a new heading", "- [ ] a (due 2026-12-30)\n", "\n## More\nz\n"],
    ["other words", "- [ ] a", "- [ ] b"],
    ["another heading for one's own", "## Mine", "## Yours"],
    ["a heading of one's own under it", "x\n", "x\n\n## More\nz\n"],
    ["a section that was taken out", "## About\nx\n\n", ""],
    ["the same heading in other letters", "## Next", "## next"],
  ])("says nothing about %s", (_, from, to) => expect(said(from, to)).toBeNull());
});
