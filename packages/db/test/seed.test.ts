// `pnpm db:seed` logic on PGlite: the account can log in (Better Auth credential row), the data goes
// through the real services (revisions, pending changes, RLS) and re-running changes nothing.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createPackRegistry, createServices, MediaService, mediaIdOf, readPhoto } from "@core/domain";
import { FakeImageProcessor, InMemoryMediaStore } from "@core/domain/testing";
import { Parse5MetaReader, SharpImageProcessor } from "@core/media";
import { defaultPacks } from "@core/packs";
import { verifyPassword } from "better-auth/crypto";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { demoSteps } from "../scripts/seed/demo-data.ts";
import { FixtureLinkFetcher, SEED_LINK_PAGES } from "../scripts/seed/link-pages.ts";
import { RECIPE_PHOTO_PICKS, SEED_PHOTO_DIR } from "../scripts/seed/recipe-photos.ts";
import { seedDemo } from "../scripts/seed/seed-demo.ts";
import { createTestDb, rowsOf, type TestDb } from "../src/testing/index.ts";

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
  store = new InMemoryMediaStore();
});

const now = new Date("2026-12-06T12:00:00Z");
let store = new InMemoryMediaStore();
const fetcher = new FixtureLinkFetcher();
const seed = (processor: FakeImageProcessor | SharpImageProcessor = new FakeImageProcessor()) =>
  seedDemo({
    media: { store, processor },
    ownerDb: t.ownerDb,
    uow: t.uow,
    packs: defaultPacks,
    email: "demo@example.com",
    password: "demo-password-123",
    appUrl: "http://localhost:3000",
    now,
    linkPreviews: { fetcher, reader: new Parse5MetaReader() },
  });

/** Width and height from a JPEG's start-of-frame marker (baseline or progressive). */
function jpegSize(bytes: Buffer): { width: number; height: number } | undefined {
  let i = 2;
  while (i + 9 < bytes.length && bytes[i] === 0xff) {
    const marker = bytes[i + 1] ?? 0;
    const length = bytes.readUInt16BE(i + 2);
    if (marker === 0xc0 || marker === 0xc2) {
      return { height: bytes.readUInt16BE(i + 5), width: bytes.readUInt16BE(i + 7) };
    }
    i += 2 + length;
  }
  return undefined;
}

const count = async (query: ReturnType<typeof sql>) =>
  Number(rowsOf<{ n: number | string }>(await t.ownerDb.execute(query))[0]?.n);

describe("seedDemo", () => {
  it("creates a user with a working email/password login", async () => {
    const res = await seed();
    expect(res.status).toBe("created");
    const [account] = rowsOf<{ password: string; account_id: string }>(
      await t.ownerDb.execute(
        sql`select password, account_id from account where user_id = ${res.userId} and provider_id = 'credential'`,
      ),
    );
    expect(account?.account_id).toBe(res.userId);
    expect(await verifyPassword({ hash: account?.password ?? "", password: "demo-password-123" })).toBe(true);
  });

  it("writes every step through the services: records, revisions, an archive and pending changes", async () => {
    const res = await seed();
    const creates = demoSteps.filter((s) => s.kind === "create").length;
    // Active records: Jamie and the paella are still in the Inbox; the banana bread is archived.
    expect(res.records).toBe(creates - 3);
    expect(res.pending).toBe(5); // agent role change, two staged creates, agent archive, a finished book
    const approved = demoSteps.filter((s) => s.kind === "approve").length;
    expect(
      await count(sql`select count(*) as n from record_revisions where approved_via = 'dashboard'`),
    ).toBe(approved);
    expect(await count(sql`select count(*) as n from records where status = 'archived'`)).toBe(1);
    expect(await count(sql`select count(*) as n from record_revisions`)).toBeGreaterThan(res.records);
    // History is spread over the weeks before `now`: no timestamp is left at the real wall clock.
    const [span] = rowsOf<{ first: Date; last: Date }>(
      await t.ownerDb.execute(sql`
        select min(t) as first, max(t) as last from (
          select created_at as t from record_revisions
          union all select created_at from records union all select updated_at from records
          union all select created_at from pending_changes
          union all select resolved_at from pending_changes where resolved_at is not null) s`),
    );
    expect(new Date(span?.last ?? 0).getTime()).toBeLessThan(now.getTime());
    expect(now.getTime() - new Date(span?.first ?? 0).getTime()).toBeGreaterThan(14 * 24 * 3600 * 1000);
  });

  it("seeds follow-ups (overdue, due soon, undated, done) and contact details for a few people", async () => {
    await seed();
    const rows = rowsOf<{ name: string; follow_ups: unknown; emails: unknown; links: unknown }>(
      await t.ownerDb.execute(sql`
        select data->>'name' as name, data->'follow_ups' as follow_ups, data->'emails' as emails,
               data->'links' as links
        from records where pack_type = 'relationships' and status = 'active'`),
    );
    const byName = Object.fromEntries(rows.map((r) => [r.name, r]));
    expect(byName["Priya Raman"]?.follow_ups).toEqual([
      { what: "Send her the ultra training plan", due: "2026-12-04", done: false, created: "2026-10-12" },
      { what: "Ask how Mira is settling in at school", done: false, created: "2026-11-08" },
    ]);
    expect(byName["Marcus Lee"]?.follow_ups).toMatchObject([{ due: "2026-12-11", done: false }]);
    expect(byName["Sarah Jenkins"]?.follow_ups).toEqual([
      { what: "Intro her to Dev about the platform role", done: false, created: "2026-11-20" },
    ]);
    expect(byName.Mum?.follow_ups).toMatchObject([{ done: true }]);
    const withEmail = rows.filter((r) => Array.isArray(r.emails) && r.emails.length > 0).map((r) => r.name);
    expect(withEmail.sort()).toEqual([
      "Dev Kapoor",
      "Elena García",
      "Nora Lindqvist",
      "Sam Rivera",
      "Sarah Jenkins",
    ]);
    expect(byName["Lukas Weber"]?.links).toEqual([
      { label: "SoundCloud", url: "https://soundcloud.com/lukas-weber-example" },
    ]);
    // Mostly friends and family, never a sales pipeline (2026-12-09).
    const types = await t.ownerDb.execute(
      sql`select data->>'relationship_type' as type from records where pack_type = 'relationships'`,
    );
    const kinds = rowsOf<{ type: string }>(types).map((r) => r.type);
    expect(kinds).not.toContain("client");
    expect(kinds.filter((k) => k === "friend" || k === "family").length).toBeGreaterThan(kinds.length / 2);
  });

  it("links records across packs, and the link index matches every record's data", async () => {
    await seed();
    const linked = rowsOf<{ title: string; n: number | string }>(
      await t.ownerDb.execute(sql`
        select r.data->>'name' as title, count(*) as n from record_links l
        join records r on r.id = l.to_record_id group by 1 order by 1`),
    );
    expect(linked.map((r) => [r.title, Number(r.n)])).toEqual(
      expect.arrayContaining([
        ["Mum", 2],
        ["Sam Rivera", 2],
      ]),
    );
    // The index is derived from data: no record names a link the index lacks, and vice versa.
    const drift = await count(sql`
      select count(*) as n from (
        (select r.id, (x->>'record_id')::uuid as to_id from records r,
           jsonb_array_elements(coalesce(r.data->'related', '[]'::jsonb)) x
         except select from_record_id, to_record_id from record_links)
        union all
        (select from_record_id, to_record_id from record_links
         except select r.id, (x->>'record_id')::uuid from records r,
           jsonb_array_elements(coalesce(r.data->'related', '[]'::jsonb)) x)
      ) d`);
    expect(drift).toBe(0);
  });

  it("is idempotent: a second run with the same email changes nothing", async () => {
    const first = await seed();
    const records = await count(sql`select count(*) as n from records`);
    const second = await seed();
    expect(second).toMatchObject({ status: "exists", userId: first.userId });
    expect(await count(sql`select count(*) as n from records`)).toBe(records);
    expect(await count(sql`select count(*) as n from "user"`)).toBe(1);
  });
});

describe("demo recipe photos (uploaded through the media pipeline, spec 07 D8)", () => {
  const photoDir = SEED_PHOTO_DIR;

  it("photo-first: every seeded recipe has its own uploaded, credited photo; the bundled files are seed input", async () => {
    const res = await seed(new SharpImageProcessor());
    const rows = rowsOf<{ id: string; title: string; photo: unknown }>(
      await t.ownerDb.execute(
        sql`select id, data->>'title' as title, data->'photo' as photo from records where pack_type = 'recipes'`,
      ),
    );
    const credits = readFileSync(join(photoDir, "CREDITS.md"), "utf8");
    // Every recipe record (the archived one too); only the suggestion still in the Inbox has none.
    expect(rows.length).toBe(13);
    const mediaIds = new Set<string>();
    for (const row of rows) {
      const photo = readPhoto(row.photo);
      expect(photo, row.title).toBeDefined();
      const mediaId = mediaIdOf(photo?.src ?? "");
      expect(mediaId, row.title).toBeDefined();
      mediaIds.add(mediaId ?? "");
      const media = await t.uow.forTenant(res.userId, (r) => r.media.findById(mediaId ?? ""));
      expect(media, row.title).toMatchObject({
        status: "ready",
        recordId: row.id,
        detachedAt: null,
        contentType: "image/webp",
      });
      expect(media?.width).toBe(1600);
      expect(media?.bytes).toBeLessThan(600_000);
      for (const key of Object.values(media?.keys ?? {})) expect(store.objects.has(key), key).toBe(true);
      expect(photo?.credit?.source_url).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
      expect(credits).toContain(photo?.credit?.author ?? "-");
    }
    expect(mediaIds.size).toBe(13); // one upload per dish, none shared
    expect(store.objects.size).toBe(13 * 3); // three sizes each; the original is not kept
    // Every pick points at a credited seed file, and every bundled photo is someone's pick.
    for (const pick of Object.values(RECIPE_PHOTO_PICKS)) {
      expect(existsSync(join(photoDir, pick.file)), pick.file).toBe(true);
      expect(credits).toContain(`\`${pick.file}\``);
      expect(statSync(join(photoDir, pick.file)).size).toBeLessThanOrEqual(350_000);
    }
    const bundled = readdirSync(photoDir).filter((f) => /\.(jpe?g|png|webp)$/.test(f));
    expect(bundled.sort()).toEqual(
      Object.values(RECIPE_PHOTO_PICKS)
        .map((p) => p.file)
        .sort(),
    );
    for (const file of bundled) {
      const bytes = readFileSync(join(photoDir, file));
      expect([...bytes.subarray(0, 3)], file).toEqual([0xff, 0xd8, 0xff]);
      expect(jpegSize(bytes), file).toEqual({ width: 2000, height: 1333 });
    }
    // Nothing is served from public/ any more.
    expect(
      existsSync(join(dirname(fileURLToPath(import.meta.url)), "../../../apps/web/public/recipe-photos")),
    ).toBe(false);
  }, 60_000);

  it("purging the demo account's media (db:seed --reset) deletes every stored object", async () => {
    const res = await seed();
    expect(store.objects.size).toBe(39);
    const services = createServices({
      uow: t.uow,
      packs: createPackRegistry([...defaultPacks]),
      clock: { now: () => new Date() },
      ids: { uuid: () => crypto.randomUUID() },
      appUrl: "http://x",
    });
    const media = new MediaService({
      uow: t.uow,
      packs: createPackRegistry([...defaultPacks]),
      clock: { now: () => new Date() },
      ids: { uuid: () => crypto.randomUUID() },
      store,
      processor: new FakeImageProcessor(),
      records: services.records,
    });
    expect(await media.purgeUser(res.userId)).toEqual({ deleted: 13 });
    expect(store.objects.size).toBe(0);
  });

  it("photos are set the way the app allows: by the user, never in an assistant's write", async () => {
    await seed();
    const agentPhotos = await count(sql`
      select count(*) as n from record_revisions r
      where r.pack_type = 'recipes' and r.actor <> 'user'
        and r.new_data ? 'photo' and (r.previous_data is null or not (r.previous_data ? 'photo'))`);
    expect(agentPhotos).toBe(0);
    const pendingPhotos = await count(sql`select count(*) as n from pending_changes where payload ? 'photo'`);
    expect(pendingPhotos).toBe(0);
    // Agent-captured recipes get theirs in a dashboard edit right after approval.
    const updates = demoSteps.filter((s) => s.kind === "update" && "photo" in s.data);
    expect(updates.length).toBeGreaterThan(0);
    expect(updates.every((s) => s.kind === "update" && s.who === "user")).toBe(true);
  });
});

describe("demo link previews (spec 08 §8)", () => {
  it("come from the bundled pages, never the network: full previews, one plain-link fallback, no photo changes", async () => {
    const fetchPage = vi.spyOn(fetcher, "fetchPage");
    const fetchImage = vi.spyOn(fetcher, "fetchImage");
    const res = await seed();
    const rows = rowsOf<{
      title: string;
      url: string;
      status: string;
      p_title: string | null;
      site: string | null;
      photo_state: string;
    }>(
      await t.ownerDb.execute(sql`
        select r.data->>'title' as title, p.url, p.status, p.title as p_title, p.site_name as site, p.photo_state
        from link_previews p join records r on r.id = p.record_id and r.user_id = p.user_id
        where p.user_id = ${res.userId} order by 1`),
    );
    expect(rows.map((r) => [r.title, r.status, r.p_title, r.site, r.photo_state])).toEqual([
      // Articles have no photo field, so their previews never look for one (photo_state "none").
      ["1,000 True Fans", "ready", "1,000 True Fans", "The Technium", "none"],
      ["Kimchi Fried Rice", "ready", "Kimchi fried rice (Kimchi-bokkeumbap)", "Maangchi", "had_photo"],
      [
        "Politics and the English Language",
        "ready",
        "Politics and the English Language",
        "The Orwell Foundation",
        "none",
      ],
      ["Pork Carnitas Tacos", "ready", "Crispy Pork Carnitas Tacos", "Bon Appétit", "had_photo"],
      ["Shakshuka", "ready", null, null, "had_photo"],
      ["The Checklist", "ready", "The Checklist", "The New Yorker", "none"],
      ["The Psychology of Money", "ready", "The Psychology of Money", "Collaborative Fund", "none"],
      ["The Tail End", "ready", "The Tail End", "Wait But Why", "none"],
      ["Unhappy Meals", "ready", "Unhappy Meals", "Michael Pollan", "none"],
      ["Weeknight Pad Thai", "ready", "Weeknight Pad Thai", "Serious Eats", "had_photo"],
    ]);
    for (const row of rows) expect(Object.keys(SEED_LINK_PAGES)).toContain(row.url);
    expect(fetchPage).toHaveBeenCalledTimes(10);
    expect(fetchImage).not.toHaveBeenCalled();
    // Previews never write to the records: no system revisions in the demo.
    expect(
      await count(
        sql`select count(*) as n from record_revisions where user_id = ${res.userId} and actor = 'system'`,
      ),
    ).toBe(0);
  });
});
