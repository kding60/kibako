import { parseTypeFile } from "@core/vault";
import { expect, it } from "vitest";
import { parse } from "yaml";
import { baseFileText } from "../src/base-file.ts";

it("writes a base that lists the type's notes as cards and as a table", () => {
  const { type } = parseTypeFile("tea", "```yaml\nname: Teas\nfolder: teas\nfields:\n  origin: text\n```\n");
  if (!type) throw new Error("the type should be usable");
  expect(parse(baseFileText(type, "kibako-cards"))).toMatchObject({
    filters: { and: ['kibako == "tea"'] },
    views: [{ type: "kibako-cards" }, { type: "table", order: ["file.name", "origin"] }],
  });
});
