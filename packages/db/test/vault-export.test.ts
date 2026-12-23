// `pnpm vault:export` on the seeded demo account: every record becomes a note its type reads without
// a problem, nothing already in the vault is touched, and nothing a person kept is dropped.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createPackRegistry } from "@core/domain";
import { FakeImageProcessor, InMemoryMediaStore } from "@core/domain/testing";
import { Parse5MetaReader } from "@core/media";
import { defaultPacks } from "@core/packs";
import { noteTypeOf, parseNote, parseTypeFile } from "@core/vault";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FixtureLinkFetcher } from "../scripts/seed/link-pages.ts";
import { seedDemo } from "../scripts/seed/seed-demo.ts";
import { type ExportResult, exportVault, fileNameOf } from "../scripts/vault-export/export.ts";
import { shapes } from "../scripts/vault-export/shapes.ts";
import { createTestDb, type TestDb } from "../src/testing/index.ts";

const starterTypes = resolve(fileURLToPath(import.meta.url), "../../../vault/types");
const packs = createPackRegistry([...defaultPacks]);
const store = new InMemoryMediaStore();
let t: TestDb;
let userId: string;
let vault: string;
let first: ExportResult;
const run = () => exportVault({ uow: t.uow, packs, store, userId, vault, starterTypes });
const files = () =>
  readdirSync(vault, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => join(f.parentPath, f.name).slice(vault.length + 1))
    .sort();
const text = (path: string) => readFileSync(join(vault, path), "utf8");
const OWN = "my own words, not Kibako's\n";

beforeAll(async () => {
  t = await createTestDb();
  ({ userId } = await seedDemo({
    media: { store, processor: new FakeImageProcessor() },
    ownerDb: t.ownerDb,
    uow: t.uow,
    packs: defaultPacks,
    email: "demo@example.com",
    password: "demo-password-123",
    appUrl: "http://localhost:3000",
    now: new Date("2026-12-06T12:00:00Z"),
    linkPreviews: { fetcher: new FixtureLinkFetcher(), reader: new Parse5MetaReader() },
  }));
  vault = mkdtempSync(join(tmpdir(), "vault-export-"));
  mkdirSync(join(vault, "cooking"));
  writeFileSync(join(vault, "cooking/Shakshuka.md"), OWN);
  first = await run();
});
afterAll(async () => {
  rmSync(vault, { recursive: true, force: true });
  await t.close();
});

describe("exportVault", () => {
  it("writes every active record as a note its type reads without a problem", async () => {
    const records = await t.uow.forTenant(userId, (r) => r.records.countsByPack());
    const total = Object.values(records).reduce((a, b) => a + b, 0);
    const paths = Object.values(first.written).flat();
    expect(paths.length + first.kept.length).toBe(total);
    expect(Object.keys(first.written).sort()).toEqual(["article", "memory", "person", "recipe", "shelf"]);
    for (const path of paths) {
      const id = noteTypeOf(text(path)) ?? "";
      const { type } = parseTypeFile(id, text(`_types/${id}.md`));
      if (!type) throw new Error(id);
      const images: string[] = [];
      const note = parseNote(type, text(path), {
        fileName: path.replace(/^.*\/|\.md$/g, ""),
        resolveImage: (target) => {
          images.push(target);
          return { src: `/media/${crypto.randomUUID()}` };
        },
      });
      expect([path, note.problems]).toEqual([path, []]);
      for (const image of images) expect(files()).toContain(`attachments/${image}`);
    }
    expect(first.photos).toBeGreaterThan(0);
  });

  it("links related notes by a name that exists", () => {
    const names = new Set(files().map((f) => f.replace(/^.*\/|\.md$/g, "")));
    const links = Object.values(first.written)
      .flat()
      .flatMap((p) => [...(text(p).split("## Related\n")[1] ?? "").matchAll(/^- \[\[([^\]|]+)/gm)])
      .map((m) => m[1] ?? "");
    expect(links.length).toBeGreaterThan(0);
    expect(links.filter((l) => !names.has(l))).toEqual([]);
  });

  it("says what is not in the notes", () => {
    expect(first.notes.join("\n")).toMatch(/5 change\(s\) still waiting/);
    expect(first.notes.join("\n")).toMatch(/1 archived record/);
  });

  it("leaves what is already in the vault alone, on every run", async () => {
    expect(first.kept).toEqual(["cooking/Shakshuka.md"]);
    expect(text("cooking/Shakshuka.md")).toBe(OWN);
    const before = files().map((f) => [f, text(f)]);
    const again = await run();
    expect(again.written).toEqual({});
    expect(files().map((f) => [f, text(f)])).toEqual(before);
  });
});

describe("shapes", () => {
  // A field added to a pack later must be given a place here, or it would be lost without a word.
  const elsewhere = ["related", "photo", "macros", "follow_ups.created"];
  it.each(defaultPacks.map((p) => [p.type, p] as const))("%s: every field ends up in the note", (type) => {
    const source = readFileSync(
      resolve(fileURLToPath(import.meta.url), "../../scripts/vault-export/shapes.ts"),
      "utf8",
    );
    const pack = defaultPacks.find((p) => p.type === type);
    const fields = Object.keys((pack?.schema as unknown as { shape?: object })?.shape ?? {});
    expect(fields.length).toBeGreaterThan(0);
    expect(shapes[type]).toBeDefined();
    const missing = fields.filter(
      (f) => !elsewhere.includes(f) && !new RegExp(`\\b[a-z]\\.${f}\\b`).test(source),
    );
    expect(missing).toEqual([]);
  });

  it("keeps a client, a channel and links that the person type has no field for", () => {
    const note = shapes.relationships?.({
      name: "Ana",
      relationship_type: "client",
      emails: [],
      interests: [],
      dietary_restrictions: [],
      gift_ideas: [],
      follow_ups: [],
      links: [{ label: "Site", url: "https://ana.example" }],
      touchpoints: [{ date: "2026-12-01", summary: "Lunch", channel: "other" }],
    } as never);
    expect(note?.data.relationship).toBe("other");
    expect(note?.also).toEqual(["Relationship: client", "[Site](https://ana.example)"]);
  });
});

describe("fileNameOf", () => {
  it.each([
    ["Pad Thai", "Pad Thai"],
    ["Dune: Part Two", "Dune - Part Two"],
    ["What/if? [draft] #2", "What if draft 2"],
    ["../../etc/passwd", "etc passwd"],
    [".hidden", "hidden"],
    ["_types", "types"],
    ["???", "Untitled"],
    ["Crème brûlée", "Crème brûlée"],
  ])("%s → %s", (title, name) => expect(fileNameOf(title)).toBe(name));
});
