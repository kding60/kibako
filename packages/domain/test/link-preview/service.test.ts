// LinkPreviewService (spec 08 §3) and the post-commit hook (L3). InMemory UoW, fake fetcher/reader,
// fake media store/processor. No network.
import { describe, expect, it } from "vitest";
import {
  type Actor,
  createPackRegistry,
  createServices,
  type FetchedImage,
  type FetchedPage,
  type FetchResult,
  type HtmlMetaReader,
  type LinkFetcher,
  LinkPreviewService,
  MediaService,
  photoValueSchema,
  type RawPageMeta,
  type Result,
  type TenantRepos,
} from "../../src/index.ts";
import {
  FAKE_JPEG,
  FakeImageProcessor,
  fixedClock,
  InMemoryMediaStore,
  InMemoryUnitOfWork,
  sequentialIds,
} from "../../src/testing/index.ts";
import { samplePack, sampleSchema } from "../fixtures/sample-pack.ts";

const schema = sampleSchema.extend({ photo: photoValueSchema.optional() });
const dishes = samplePack({
  type: "dishes",
  displayName: "Dishes",
  captureMode: "auto",
  schema,
  sourceLink: { field: "url", photoField: "photo" },
});
const drafts = samplePack({
  type: "drafts",
  displayName: "Drafts",
  captureMode: "suggest",
  schema,
  sourceLink: { field: "url", photoField: "photo" },
});
const plain = samplePack({ type: "plain", displayName: "Plain", schema });

const user: Actor = { kind: "user", detail: "dashboard" };
const agent: Actor = { kind: "agent", detail: "claude-code" };
const ALICE = "user-alice";
const PAGE = "https://cooking.example.test/pad-thai";
const IMAGE = "https://img.example.test/pad-thai.jpg";

/** Pages are keyed by URL; the HTML string is a key into `metas` (the fake reader). */
class FakeFetcher implements LinkFetcher {
  pages = new Map<string, FetchResult<FetchedPage>>();
  images = new Map<string, FetchResult<FetchedImage>>();
  calls: string[] = [];
  async fetchPage(url: string): Promise<FetchResult<FetchedPage>> {
    this.calls.push(`page ${url}`);
    return this.pages.get(url) ?? { ok: false, failure: { code: "network" } };
  }
  async fetchImage(url: string): Promise<FetchResult<FetchedImage>> {
    this.calls.push(`image ${url}`);
    return this.images.get(url) ?? { ok: false, failure: { code: "network" } };
  }
  page(url: string, key: string) {
    this.pages.set(url, { ok: true, value: { finalUrl: url, html: key } });
  }
  image(url: string) {
    this.images.set(url, { ok: true, value: { finalUrl: url, bytes: FAKE_JPEG, contentType: "image/jpeg" } });
  }
}

class FakeReader implements HtmlMetaReader {
  metas = new Map<string, RawPageMeta>();
  read(html: string): RawPageMeta {
    const meta = this.metas.get(html);
    if (!meta) throw new Error("unparseable");
    return meta;
  }
}

const fullMeta: RawPageMeta = {
  title: "Pad Thai | Example",
  metas: [
    { key: "og:title", content: "Weeknight Pad Thai" },
    { key: "og:site_name", content: "Example Kitchen" },
    { key: "og:description", content: "Tamarind, <b>fish sauce</b> &amp; lime." },
    { key: "og:image", content: IMAGE },
  ],
  jsonLd: [],
};

function setup(opts: { quotaBytes?: number; fetchesPerMinute?: number; enabled?: boolean } = {}) {
  const clock = fixedClock("2026-03-01T10:00:00.000Z");
  const uow = new InMemoryUnitOfWork({ clock, ids: sequentialIds("aa") });
  const ids = sequentialIds("bb");
  const packs = createPackRegistry([dishes, drafts, plain]);
  const written: string[] = [];
  const services = createServices({
    uow,
    packs,
    clock,
    ids,
    appUrl: "https://app.test",
    onRecordWritten: (_userId, recordId) => written.push(recordId),
  });
  const processor = new FakeImageProcessor();
  const media = new MediaService({
    uow,
    packs,
    clock,
    ids,
    store: new InMemoryMediaStore(),
    processor,
    records: services.records,
    ...(opts.quotaBytes ? { limits: { quotaBytes: opts.quotaBytes } } : {}),
  });
  const fetcher = new FakeFetcher();
  const reader = new FakeReader();
  reader.metas.set("full", fullMeta);
  reader.metas.set("empty", { metas: [], jsonLd: [] });
  const previews = new LinkPreviewService({
    uow,
    packs,
    clock,
    fetcher,
    reader,
    media,
    limits: opts.fetchesPerMinute ? { fetchesPerMinute: opts.fetchesPerMinute } : {},
    ...(opts.enabled === false ? { enabled: false } : {}),
  });
  const as = <T>(fn: (r: TenantRepos) => Promise<T>) => uow.forTenant(ALICE, fn);
  return { clock, uow, services, media, processor, fetcher, reader, previews, written, as };
}

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r.error)}`);
  return r.value;
}

async function create(
  t: ReturnType<typeof setup>,
  data: Record<string, unknown>,
  actor = user,
  pack = "dishes",
) {
  return value(
    await t.services.records.upsert(ALICE, actor, { packType: pack, data: { title: "Pad thai", ...data } }),
  );
}

async function record(t: ReturnType<typeof setup>, id: string) {
  return value(await t.services.records.get(ALICE, id));
}

describe("post-commit hook (spec 08 L3)", () => {
  it("fires once per written record after commit, for creates, updates, reverts and approvals", async () => {
    const t = setup();
    const a = await create(t, {});
    expect(t.written).toEqual([a.recordId]);
    await t.services.records.upsert(ALICE, user, {
      packType: "dishes",
      id: a.recordId,
      data: { notes: "x" },
    });
    expect(t.written).toEqual([a.recordId, a.recordId]);
    await t.services.history.revert(ALICE, user, { recordId: a.recordId });
    expect(t.written).toHaveLength(3);
    const staged = await create(t, { title: "Staged" }, agent, "drafts");
    expect(staged.status).toBe("pending");
    expect(t.written).toHaveLength(3); // a staged create writes no record
    value(await t.services.pending.approve(ALICE, user, staged.pendingChangeId as string));
    expect(t.written.at(-1)).toBe(staged.recordId);
  });

  it("does not fire for a rolled-back write (validation failure) or a no-op update", async () => {
    const t = setup();
    const bad = await t.services.records.upsert(ALICE, user, { packType: "dishes", data: { title: "" } });
    expect(bad.ok).toBe(false);
    expect(t.written).toEqual([]);
    const a = await create(t, { notes: "same" });
    await t.services.records.upsert(ALICE, user, {
      packType: "dishes",
      id: a.recordId,
      data: { notes: "same" },
    });
    expect(t.written).toEqual([a.recordId]);
  });

  it("a listener that throws never fails the write", async () => {
    const clock = fixedClock();
    const uow = new InMemoryUnitOfWork({ clock });
    const errors: unknown[] = [];
    const services = createServices({
      uow,
      packs: createPackRegistry([dishes]),
      clock,
      ids: sequentialIds("cc"),
      appUrl: "https://app.test",
      onRecordWritten: () => {
        throw new Error("listener");
      },
      onListenerError: (e) => errors.push(e),
    });
    const res = await services.records.upsert(ALICE, user, { packType: "dishes", data: { title: "X" } });
    expect(res.ok).toBe(true);
    expect(errors).toHaveLength(1);
  });
});

describe("syncAfterWrite: when it fetches", () => {
  it("fetches on create, stores cleaned metadata, and not again on a save without a link change", async () => {
    const t = setup();
    t.fetcher.page(PAGE, "full");
    const a = await create(t, { url: PAGE, photo: undefined });
    const out = await t.previews.syncAfterWrite(ALICE, a.recordId);
    expect(out).toMatchObject({ kind: "fetched", status: "ready" });
    const view = value(await t.previews.get(ALICE, a.recordId));
    expect(view).toMatchObject({
      url: PAGE,
      host: "cooking.example.test",
      status: "ready",
      title: "Weeknight Pad Thai",
      siteName: "Example Kitchen",
      description: "Tamarind, fish sauce & lime.",
      refreshable: true,
    });
    const calls = t.fetcher.calls.length;
    await t.services.records.upsert(ALICE, user, {
      packType: "dishes",
      id: a.recordId,
      data: { notes: "tweak" },
    });
    expect(await t.previews.syncAfterWrite(ALICE, a.recordId)).toEqual({ kind: "nothing" });
    expect(t.fetcher.calls).toHaveLength(calls);
  });

  it("re-fetches when the link changes, and keeps the old row for an undo", async () => {
    const t = setup();
    const other = "https://other.example.test/x";
    t.fetcher.page(PAGE, "empty");
    t.fetcher.page(other, "full");
    const a = await create(t, { url: PAGE });
    await t.previews.syncAfterWrite(ALICE, a.recordId);
    await t.services.records.upsert(ALICE, user, {
      packType: "dishes",
      id: a.recordId,
      data: { url: other },
    });
    await t.previews.syncAfterWrite(ALICE, a.recordId);
    expect(t.fetcher.calls.filter((c) => c.startsWith("page"))).toEqual([`page ${PAGE}`, `page ${other}`]);
    await t.services.history.revert(ALICE, user, { recordId: a.recordId });
    expect(await t.previews.syncAfterWrite(ALICE, a.recordId)).toEqual({ kind: "nothing" });
    expect(value(await t.previews.get(ALICE, a.recordId))?.url).toBe(PAGE);
  });

  it("never fetches YouTube links or links on other ports; a pack without sourceLink is ignored", async () => {
    const t = setup();
    for (const url of [
      "https://www.youtube.com/watch?v=abc",
      "https://youtu.be/abc",
      "https://example.test:8080/x",
    ]) {
      const a = await create(t, { url, title: url });
      expect(await t.previews.syncAfterWrite(ALICE, a.recordId)).toEqual({ kind: "nothing" });
      expect(value(await t.previews.get(ALICE, a.recordId))).toMatchObject({
        status: "none",
        refreshable: false,
      });
    }
    const p = await create(t, { url: PAGE }, user, "plain");
    expect(await t.previews.syncAfterWrite(ALICE, p.recordId)).toEqual({ kind: "nothing" });
    expect(value(await t.previews.get(ALICE, p.recordId))).toBeNull();
    expect(t.fetcher.calls).toEqual([]);
  });

  it("a failed fetch is stored quietly (failed, no metadata); a page with nothing is ready and empty", async () => {
    const t = setup();
    t.fetcher.pages.set(PAGE, { ok: false, failure: { code: "blocked" } });
    const a = await create(t, { url: PAGE });
    expect(await t.previews.syncAfterWrite(ALICE, a.recordId)).toMatchObject({
      status: "failed",
      failure: "blocked",
    });
    expect(value(await t.previews.get(ALICE, a.recordId))).toMatchObject({ status: "failed", title: null });
    const b = await create(t, { url: "https://empty.example.test/", title: "B" });
    t.fetcher.page("https://empty.example.test/", "empty");
    await t.previews.syncAfterWrite(ALICE, b.recordId);
    expect(value(await t.previews.get(ALICE, b.recordId))).toMatchObject({
      status: "ready",
      title: null,
      siteName: null,
      description: null,
    });
  });

  it("an unparseable page is a quiet failure", async () => {
    const t = setup();
    t.fetcher.page(PAGE, "garbage");
    const a = await create(t, { url: PAGE });
    expect(await t.previews.syncAfterWrite(ALICE, a.recordId)).toMatchObject({ failure: "unreadable" });
  });

  it("rate limit: past the per-minute limit nothing is claimed; the next save after a minute fetches", async () => {
    const t = setup({ fetchesPerMinute: 2 });
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const url = `https://site${i}.example.test/`;
      t.fetcher.page(url, "empty");
      ids.push((await create(t, { url, title: `T${i}` })).recordId);
    }
    expect(await t.previews.syncAfterWrite(ALICE, ids[0] as string)).toMatchObject({ kind: "fetched" });
    expect(await t.previews.syncAfterWrite(ALICE, ids[1] as string)).toMatchObject({ kind: "fetched" });
    expect(await t.previews.syncAfterWrite(ALICE, ids[2] as string)).toEqual({ kind: "rate_limited" });
    expect(value(await t.previews.get(ALICE, ids[2] as string))?.status).toBe("none");
    t.clock.advance(61_000);
    expect(await t.previews.syncAfterWrite(ALICE, ids[2] as string)).toMatchObject({ kind: "fetched" });
  });

  it("a pending row is left alone while fresh and reported failed (and retried) once stale", async () => {
    const t = setup();
    const a = await create(t, { url: PAGE });
    await t.as((r) => r.linkPreviews.claim(a.recordId, PAGE, t.clock.now()));
    expect(await t.previews.syncAfterWrite(ALICE, a.recordId)).toEqual({ kind: "nothing" });
    expect(value(await t.previews.get(ALICE, a.recordId))?.status).toBe("pending");
    t.clock.advance(61_000);
    expect(value(await t.previews.get(ALICE, a.recordId))?.status).toBe("failed");
    t.fetcher.page(PAGE, "full");
    expect(await t.previews.syncAfterWrite(ALICE, a.recordId)).toMatchObject({ status: "ready" });
  });

  it("never throws: an infrastructure error in the fetcher is logged without user data", async () => {
    const t = setup();
    const logs: string[] = [];
    const previews = new LinkPreviewService({
      uow: t.uow,
      packs: createPackRegistry([dishes]),
      clock: t.clock,
      fetcher: {
        fetchPage: () => Promise.reject(new TypeError("boom at 10.0.0.1")),
        fetchImage: () => Promise.reject(new Error("x")),
      },
      reader: t.reader,
      media: t.media,
      log: (m) => logs.push(m),
    });
    const a = await create(t, { url: PAGE });
    expect(await previews.syncAfterWrite(ALICE, a.recordId)).toEqual({ kind: "nothing" });
    expect(logs).toEqual(["link preview sync failed (TypeError)"]);
  });
});

describe("the photo from the link (spec 08 L6–L8)", () => {
  it("a recipe without a photo gets the page's photo through the upload pipeline, as a system revision", async () => {
    const t = setup();
    t.fetcher.page(PAGE, "full");
    t.fetcher.image(IMAGE);
    const a = await create(t, { url: PAGE });
    const out = await t.previews.syncAfterWrite(ALICE, a.recordId);
    expect(out).toMatchObject({ photoState: "applied" });
    const rec = await record(t, a.recordId);
    const photo = photoValueSchema.parse(rec.data.photo);
    expect(photo).toMatchObject({
      alt: "Pad thai",
      origin: "source_link",
      credit: { author: "Example Kitchen", source_url: PAGE },
    });
    expect(photo.src).toMatch(/^\/media\/[0-9a-f-]{36}$/);
    expect(t.processor.specs).toHaveLength(1); // re-encoded like an upload
    const latest = rec.recentRevisions[0];
    expect(latest).toMatchObject({ actor: "system", actorDetail: "link-preview", changedFields: ["photo"] });
    const mediaId = photo.src.slice("/media/".length);
    expect(await t.as((r) => r.media.findById(mediaId))).toMatchObject({
      status: "ready",
      recordId: a.recordId,
    });
    expect(value(await t.previews.get(ALICE, a.recordId))?.thumbnailMediaId).toBe(mediaId);
  });

  it("never replaces a photo the user already has (and downloads nothing)", async () => {
    const t = setup();
    t.fetcher.page(PAGE, "full");
    t.fetcher.image(IMAGE);
    const up = value(await t.media.upload(ALICE, FAKE_JPEG));
    const a = await create(t, { url: PAGE, photo: { src: up.src, alt: "Mine" } });
    expect(await t.previews.syncAfterWrite(ALICE, a.recordId)).toMatchObject({ photoState: "had_photo" });
    expect(t.fetcher.calls).toEqual([`page ${PAGE}`]);
    expect((await record(t, a.recordId)).data.photo).toEqual({ src: up.src, alt: "Mine" });
    expect(value(await t.previews.get(ALICE, a.recordId))?.thumbnailMediaId).toBeNull();
  });

  it("a photo the user adds while the image downloads wins; the auto upload is discarded at once", async () => {
    const t = setup();
    t.fetcher.page(PAGE, "full");
    const a = await create(t, { url: PAGE });
    const mine = value(await t.media.upload(ALICE, FAKE_JPEG));
    t.fetcher.fetchImage = async () => {
      // The user saves their own photo while the server is downloading the page's.
      await t.services.records.upsert(ALICE, user, {
        packType: "dishes",
        id: a.recordId,
        data: { photo: { src: mine.src, alt: "Mine" } },
      });
      return { ok: true, value: { finalUrl: IMAGE, bytes: FAKE_JPEG, contentType: "image/jpeg" } };
    };
    expect(await t.previews.syncAfterWrite(ALICE, a.recordId)).toMatchObject({ photoState: "had_photo" });
    expect((await record(t, a.recordId)).data.photo).toEqual({ src: mine.src, alt: "Mine" });
    const usage = value(await t.media.usage(ALICE));
    expect(usage.unsavedCount).toBe(0); // the discarded auto upload no longer counts
  });

  it("a link changed while the image downloads: the upload is discarded and the old link's row says had_photo", async () => {
    const t = setup();
    t.fetcher.page(PAGE, "full");
    const a = await create(t, { url: PAGE });
    t.fetcher.fetchImage = async () => {
      await t.services.records.upsert(ALICE, user, {
        packType: "dishes",
        id: a.recordId,
        data: { url: "https://other.example.test/x" },
      });
      return { ok: true, value: { finalUrl: IMAGE, bytes: FAKE_JPEG, contentType: "image/jpeg" } };
    };
    expect(await t.previews.syncAfterWrite(ALICE, a.recordId)).toMatchObject({ photoState: "had_photo" });
    expect((await t.as((r) => r.linkPreviews.find(a.recordId, PAGE)))?.photoState).toBe("had_photo");
    expect((await record(t, a.recordId)).data.photo).toBeUndefined();
    expect(value(await t.media.usage(ALICE)).unsavedCount).toBe(0);
  });

  it("the credit names the site, capped at the schema's 200 characters", async () => {
    const t = setup();
    const host = `${"a".repeat(60)}.${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(60)}.test`;
    const url = `https://${host}/dish`;
    t.reader.metas.set("noname", { metas: [{ key: "og:image", content: IMAGE }], jsonLd: [] });
    t.fetcher.page(url, "noname");
    t.fetcher.image(IMAGE);
    const a = await create(t, { url });
    expect(await t.previews.syncAfterWrite(ALICE, a.recordId)).toMatchObject({ photoState: "applied" });
    const photo = (await record(t, a.recordId)).data.photo as { credit: { author: string } };
    expect(photo.credit.author).toHaveLength(200);
  });

  it("a removed auto photo is remembered as declined: not re-added on the next save or a refresh", async () => {
    const t = setup();
    t.fetcher.page(PAGE, "full");
    t.fetcher.image(IMAGE);
    const a = await create(t, { url: PAGE });
    await t.previews.syncAfterWrite(ALICE, a.recordId);
    value(await t.services.records.patchField(ALICE, user, a.recordId, "data.photo", null));
    expect(await t.previews.syncAfterWrite(ALICE, a.recordId)).toEqual({ kind: "declined" });
    await t.services.records.upsert(ALICE, user, {
      packType: "dishes",
      id: a.recordId,
      data: { notes: "n" },
    });
    expect(await t.previews.syncAfterWrite(ALICE, a.recordId)).toEqual({ kind: "nothing" });
    t.clock.advance(31_000);
    value(await t.previews.refresh(ALICE, user, a.recordId));
    expect((await record(t, a.recordId)).data.photo).toBeUndefined();
    expect(t.fetcher.calls.filter((c) => c.startsWith("image"))).toHaveLength(1);
  });

  it("undoing the system revision is a decline too", async () => {
    const t = setup();
    t.fetcher.page(PAGE, "full");
    t.fetcher.image(IMAGE);
    const a = await create(t, { url: PAGE });
    await t.previews.syncAfterWrite(ALICE, a.recordId);
    value(await t.services.history.revert(ALICE, user, { recordId: a.recordId }));
    expect((await record(t, a.recordId)).data.photo).toBeUndefined();
    expect(await t.previews.syncAfterWrite(ALICE, a.recordId)).toEqual({ kind: "declined" });
  });

  it("quota full: skipped quietly before downloading, recorded, the save unaffected", async () => {
    const t = setup({ quotaBytes: 3000 }); // one fake upload = 3 × 1000 bytes
    t.fetcher.page(PAGE, "full");
    t.fetcher.image(IMAGE);
    value(await t.media.upload(ALICE, FAKE_JPEG)); // fills the quota (unsaved upload)
    const a = await create(t, { url: PAGE });
    expect(await t.previews.syncAfterWrite(ALICE, a.recordId)).toMatchObject({ photoState: "quota_full" });
    expect(t.fetcher.calls.filter((c) => c.startsWith("image"))).toEqual([]);
    expect(value(await t.previews.get(ALICE, a.recordId))).toMatchObject({
      status: "ready",
      photoNote: "quota_full",
    });
    expect((await record(t, a.recordId)).data.photo).toBeUndefined();
  });

  it("quota exceeded by the image itself (upload refusal) is quota_full too", async () => {
    const t = setup({ quotaBytes: 5000 });
    t.fetcher.page(PAGE, "full");
    t.fetcher.image(IMAGE);
    value(await t.media.upload(ALICE, FAKE_JPEG)); // 3000 of 5000 used: not full, but no room for 3000 more
    const a = await create(t, { url: PAGE });
    expect(await t.previews.syncAfterWrite(ALICE, a.recordId)).toMatchObject({ photoState: "quota_full" });
  });

  it("an image the pipeline rejects, or a failed download, leaves the record alone", async () => {
    const t = setup();
    t.fetcher.page(PAGE, "full");
    t.fetcher.images.set(IMAGE, {
      ok: true,
      value: { finalUrl: IMAGE, bytes: new TextEncoder().encode("<svg/>"), contentType: "image/svg+xml" },
    });
    const a = await create(t, { url: PAGE });
    expect(await t.previews.syncAfterWrite(ALICE, a.recordId)).toMatchObject({ photoState: "failed" });
    expect((await record(t, a.recordId)).data.photo).toBeUndefined();
    const b = await create(t, { url: "https://x.example.test/", title: "B" });
    t.fetcher.page("https://x.example.test/", "full"); // image download not configured → network failure
    expect(await t.previews.syncAfterWrite(ALICE, b.recordId)).toMatchObject({ photoState: "failed" });
  });

  it("no image declared → no_image", async () => {
    const t = setup();
    t.fetcher.page(PAGE, "empty");
    const a = await create(t, { url: PAGE });
    expect(await t.previews.syncAfterWrite(ALICE, a.recordId)).toMatchObject({ photoState: "no_image" });
  });

  it("agent path: an agent's record with a link gets the photo by a system revision; the agent still may not send photo", async () => {
    const t = setup();
    t.fetcher.page(PAGE, "full");
    t.fetcher.image(IMAGE);
    const a = await create(t, { url: PAGE }, agent);
    expect(t.written).toEqual([a.recordId]);
    await t.previews.syncAfterWrite(ALICE, a.recordId);
    const rec = await record(t, a.recordId);
    expect(rec.recentRevisions.map((r) => r.actor)).toEqual(["system", "agent"]);
    // The agent's later update without photo keeps it; one that touches photo is refused as before.
    value(
      await t.services.records.upsert(ALICE, agent, {
        packType: "dishes",
        id: a.recordId,
        data: { tags: ["x"] },
      }),
    );
    expect((await record(t, a.recordId)).data.photo).toBeDefined();
    const refused = await t.services.records.upsert(ALICE, agent, {
      packType: "dishes",
      id: a.recordId,
      data: { photo: null },
    });
    expect(refused.ok).toBe(false);
    if (!refused.ok && refused.error.code === "VALIDATION_FAILED") {
      expect(refused.error.errors[0]?.code).toBe("photo_dashboard_managed");
    }
  });

  it("a staged agent create gets its preview and photo only once approved", async () => {
    const t = setup();
    t.fetcher.page(PAGE, "full");
    t.fetcher.image(IMAGE);
    const staged = await create(t, { url: PAGE }, agent, "drafts");
    expect(await t.previews.syncAfterWrite(ALICE, staged.recordId)).toEqual({ kind: "nothing" });
    value(await t.services.pending.approve(ALICE, user, staged.pendingChangeId as string));
    expect(await t.previews.syncAfterWrite(ALICE, staged.recordId)).toMatchObject({ photoState: "applied" });
  });

  it("an archived record is never fetched", async () => {
    const t = setup();
    t.fetcher.page(PAGE, "full");
    const a = await create(t, { url: PAGE });
    value(await t.services.records.archive(ALICE, user, a.recordId));
    expect(await t.previews.syncAfterWrite(ALICE, a.recordId)).toEqual({ kind: "nothing" });
    expect(t.fetcher.calls).toEqual([]);
  });
});

describe("refresh (spec 08 §3.2)", () => {
  it("user only; cooldown per link; re-fetches metadata", async () => {
    const t = setup();
    t.fetcher.page(PAGE, "empty");
    const a = await create(t, { url: PAGE });
    await t.previews.syncAfterWrite(ALICE, a.recordId);
    const forbidden = await t.previews.refresh(ALICE, agent, a.recordId);
    expect(forbidden.ok ? null : forbidden.error.code).toBe("FORBIDDEN");
    const early = await t.previews.refresh(ALICE, user, a.recordId);
    expect(early.ok ? null : early.error).toEqual({ code: "RATE_LIMITED", retryAfterSeconds: 30 });
    t.clock.advance(30_000);
    t.fetcher.page(PAGE, "full");
    t.fetcher.image(IMAGE);
    const res = value(await t.previews.refresh(ALICE, user, a.recordId));
    expect(res.lastAttemptFailed).toBe(false);
    expect(res.view).toMatchObject({ status: "ready", title: "Weeknight Pad Thai" });
    expect((await record(t, a.recordId)).data.photo).toBeDefined();
  });

  it("a failed refresh keeps the last good preview", async () => {
    const t = setup();
    t.fetcher.page(PAGE, "full");
    const a = await create(t, { url: PAGE, photo: undefined });
    t.fetcher.image(IMAGE);
    await t.previews.syncAfterWrite(ALICE, a.recordId);
    const before = value(await t.previews.get(ALICE, a.recordId));
    t.clock.advance(31_000);
    t.fetcher.pages.set(PAGE, { ok: false, failure: { code: "timeout" } });
    const res = value(await t.previews.refresh(ALICE, user, a.recordId));
    // The attempt failed and says so; the card keeps the old text and its old date (not "just now").
    expect(res.lastAttemptFailed).toBe(true);
    expect(res.view).toMatchObject({ status: "ready", title: "Weeknight Pad Thai" });
    expect(res.view.fetchedAt).toEqual(before?.fetchedAt);
    const row = await t.as((r) => r.linkPreviews.find(a.recordId, PAGE));
    expect(row).toMatchObject({ status: "ready", failure: "timeout" });
    expect(row?.fetchedAt).toEqual(before?.fetchedAt);
  });

  it("the per-user limit counts every fetch, refreshes of the same link included", async () => {
    const t = setup({ fetchesPerMinute: 2 });
    t.fetcher.page(PAGE, "empty");
    const a = await create(t, { url: PAGE });
    await t.previews.syncAfterWrite(ALICE, a.recordId); // fetch 1 (t = 0)
    t.clock.advance(30_000);
    value(await t.previews.refresh(ALICE, user, a.recordId)); // fetch 2 (t = 30 s), the same row
    t.clock.advance(30_000);
    const third = await t.previews.refresh(ALICE, user, a.recordId); // t = 60 s: still 2 in the window
    expect(third.ok ? null : third.error).toEqual({ code: "RATE_LIMITED", retryAfterSeconds: 60 });
    expect(t.fetcher.calls.filter((c) => c.startsWith("page"))).toHaveLength(2);
    t.clock.advance(1);
    expect(value(await t.previews.refresh(ALICE, user, a.recordId)).lastAttemptFailed).toBe(false);
  });

  it("a fetch of the same link claimed by a concurrent sync while this one waited for the lock is not repeated", async () => {
    const t = setup();
    t.fetcher.page(PAGE, "full");
    const a = await create(t, { url: PAGE });
    // While this sync waits for the per-user lock, another one claims the same link.
    const racing: typeof t.uow = Object.create(t.uow);
    racing.forTenant = (userId, fn) =>
      t.uow.forTenant(userId, (repos) =>
        fn({
          ...repos,
          linkPreviews: {
            ...repos.linkPreviews,
            lockForFetch: async () => {
              await repos.linkPreviews.claim(a.recordId, PAGE, t.clock.now());
            },
          },
        }),
      );
    const previews = new LinkPreviewService({
      uow: racing,
      packs: createPackRegistry([dishes]),
      clock: t.clock,
      fetcher: t.fetcher,
      reader: t.reader,
      media: t.media,
    });
    expect(await previews.syncAfterWrite(ALICE, a.recordId)).toEqual({ kind: "nothing" });
    const early = await previews.refresh(ALICE, user, a.recordId);
    expect(early.ok ? null : early.error.code).toBe("RATE_LIMITED");
    expect(t.fetcher.calls).toEqual([]);
  });

  it("LINK_PREVIEWS=off: nothing is fetched and no Refresh is offered", async () => {
    const t = setup({ enabled: false });
    t.fetcher.page(PAGE, "full");
    const a = await create(t, { url: PAGE });
    expect(await t.previews.syncAfterWrite(ALICE, a.recordId)).toEqual({ kind: "nothing" });
    expect(value(await t.previews.get(ALICE, a.recordId))).toMatchObject({
      status: "none",
      refreshable: false,
    });
    const r = await t.previews.refresh(ALICE, user, a.recordId);
    expect(r.ok ? null : r.error.code).toBe("INVALID_STATE");
    expect(t.fetcher.calls).toEqual([]);
  });

  it("refuses records without a previewable link, archived records and unknown ids", async () => {
    const t = setup();
    const none = await create(t, {});
    const yt = await create(t, { url: "https://youtu.be/x", title: "YT" });
    const archived = await create(t, { url: PAGE, title: "Old" });
    value(await t.services.records.archive(ALICE, user, archived.recordId));
    for (const id of [none.recordId, yt.recordId, archived.recordId]) {
      const r = await t.previews.refresh(ALICE, user, id);
      expect(r.ok ? null : r.error.code).toBe("INVALID_STATE");
    }
    const missing = await t.previews.refresh(ALICE, user, "00000000-0000-4000-8000-00000000dead");
    expect(missing.ok ? null : missing.error.code).toBe("NOT_FOUND");
  });

  it("previews are per user: another user's record is not found", async () => {
    const t = setup();
    t.fetcher.page(PAGE, "full");
    const a = await create(t, { url: PAGE });
    await t.previews.syncAfterWrite(ALICE, a.recordId);
    const other = await t.previews.get("user-bob", a.recordId);
    expect(other.ok ? null : other.error.code).toBe("NOT_FOUND");
  });
});
