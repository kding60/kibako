// People's contact details (emails, phone, links) are shown only on the person's own page, never on
// cards, the table, Home or the MCP card: a glance at a list must not leak them.
import { collectFieldRefUses } from "@core/domain";
import { describe, expect, it } from "vitest";
import { relationshipsPack } from "../src/index.ts";

const CONTACT = ["data.emails", "data.phone", "data.links"];

describe("relationships: contact details stay on the detail page", () => {
  it("are not referenced by the collection view (cards, table, sections, highlights)", () => {
    const refs = collectFieldRefUses(relationshipsPack.view)
      .filter((u) => u.at.startsWith("/collection") || u.at.startsWith("/preview"))
      .map((u) => String(u.ref));
    expect(refs.length).toBeGreaterThan(0);
    expect(
      refs.filter((r) => CONTACT.some((c) => r === c || r.startsWith(`${c}[`) || r.startsWith(`${c}.`))),
    ).toEqual([]);
  });

  it("are shown on the detail page (sanity: the check above looks at the right fields)", () => {
    const refs = collectFieldRefUses(relationshipsPack.view).map((u) => String(u.ref));
    expect(CONTACT.every((c) => refs.includes(c))).toBe(true);
  });
});
