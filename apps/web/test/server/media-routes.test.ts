// Photo upload and serving routes (spec 07 §4.1, §4.3): the route handlers with an injected session
// and a real MediaService over the in-memory unit of work, fake store and fake image processor.
import {
  createPackRegistry,
  createServices,
  MAX_UPLOAD_BYTES,
  type MediaLimits,
  MediaService,
} from "@core/domain";
import {
  FAKE_JPEG,
  FakeImageProcessor,
  fixedClock,
  InMemoryMediaStore,
  InMemoryUnitOfWork,
  sequentialIds,
} from "@core/domain/testing";
import { recipesPack } from "@core/packs";
import { describe, expect, it } from "vitest";
import {
  createDiscardHandler,
  createMediaGcHandler,
  createServeHandler,
  createUploadHandler,
} from "@/lib/server/media-routes";
import { principalFor } from "@/lib/server/principal";

const ORIGIN = "https://brain.example.com";

function setup(opts: { userId?: string | null; limits?: Partial<MediaLimits> } = {}) {
  const clock = fixedClock("2026-03-01T10:00:00.000Z");
  const uow = new InMemoryUnitOfWork({ clock, ids: sequentialIds("aa") });
  const ids = { uuid: () => crypto.randomUUID() };
  const packs = createPackRegistry([recipesPack]);
  const services = createServices({ uow, packs, clock, ids, appUrl: ORIGIN });
  const store = new InMemoryMediaStore();
  const processor = new FakeImageProcessor();
  const media = new MediaService({
    uow,
    packs,
    clock,
    ids,
    store,
    processor,
    records: services.records,
    limits: opts.limits,
  });
  let current: string | null = opts.userId === undefined ? "alice" : opts.userId;
  const deps = {
    getUser: async () => (current === null ? null : { ...principalFor(false), id: current }),
    media: () => media,
    allowedOrigins: () => [ORIGIN],
  };
  return {
    store,
    processor,
    media,
    upload: createUploadHandler(deps),
    serve: createServeHandler(deps),
    discard: createDiscardHandler(deps),
    clock,
    services,
    signIn: (id: string | null) => {
      current = id;
    },
  };
}

const post = (body: BodyInit | null, headers: Record<string, string> = { origin: ORIGIN }) =>
  new Request(`${ORIGIN}/api/media`, { method: "POST", body, headers, duplex: "half" } as RequestInit);

describe("POST /api/media", () => {
  it("stores an upload for the signed-in user: 201 with the src to save and the storage use", async () => {
    const t = setup();
    const res = await t.upload(post(FAKE_JPEG as Uint8Array<ArrayBuffer>));
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as { ok: boolean; src: string; usage: { usedBytes: number } };
    expect(body.ok).toBe(true);
    expect(body.src).toMatch(/^\/media\/[0-9a-f-]{36}$/);
    expect(body.usage.usedBytes).toBe(3000);
    expect(t.store.objects.size).toBe(3);
  });

  it("401 without a session, 403 from another origin or none (no CORS, CSRF-safe)", async () => {
    const t = setup({ userId: null });
    expect((await t.upload(post(FAKE_JPEG as Uint8Array<ArrayBuffer>))).status).toBe(401);
    t.signIn("alice");
    expect(
      (await t.upload(post(FAKE_JPEG as Uint8Array<ArrayBuffer>, { origin: "https://evil.test" }))).status,
    ).toBe(403);
    expect((await t.upload(post(FAKE_JPEG as Uint8Array<ArrayBuffer>, {}))).status).toBe(403);
    expect(t.store.objects.size).toBe(0);
  });

  it("413 when the declared or actual body passes the cap, without reading it all", async () => {
    const t = setup();
    const declared = await t.upload(
      post(FAKE_JPEG as Uint8Array<ArrayBuffer>, {
        origin: ORIGIN,
        "content-length": String(MAX_UPLOAD_BYTES + 1),
      }),
    );
    expect(declared.status).toBe(413);
    const big = new Uint8Array(MAX_UPLOAD_BYTES + 10);
    big.set(FAKE_JPEG);
    const streamed = await t.upload(post(big));
    expect(streamed.status).toBe(413);
    expect(((await streamed.json()) as { error: { code: string } }).error.code).toBe("MEDIA_REJECTED");
    expect(t.processor.specs).toHaveLength(0);
  });

  it("422 for a file that is not a JPEG / PNG / WebP by its bytes, whatever it claims", async () => {
    const t = setup();
    const svg = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>");
    const res = await t.upload(post(svg, { origin: ORIGIN, "content-type": "image/jpeg" }));
    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: { message: string } }).error.message).toMatch(/JPEG, PNG or WebP/);
  });

  it("409 at the quota with the owner's copy and the usage; 429 with Retry-After past the rate", async () => {
    const full = setup({ limits: { quotaBytes: 4000 } });
    expect((await full.upload(post(FAKE_JPEG as Uint8Array<ArrayBuffer>))).status).toBe(201);
    const refused = await full.upload(post(FAKE_JPEG as Uint8Array<ArrayBuffer>));
    expect(refused.status).toBe(409);
    const body = (await refused.json()) as {
      error: { code: string; message: string; usage: { level: string } };
    };
    expect(body.error.code).toBe("QUOTA_EXCEEDED");
    expect(body.error.message).toMatch(/^This photo doesn't fit|^Your photo storage is full/);

    const atLimit = setup({ limits: { quotaBytes: 3000 } });
    await atLimit.upload(post(FAKE_JPEG as Uint8Array<ArrayBuffer>));
    const fullBody = (await (await atLimit.upload(post(FAKE_JPEG as Uint8Array<ArrayBuffer>))).json()) as {
      error: { message: string };
    };
    expect(fullBody.error.message).toBe(
      "Your photo storage is full (3 KB). Remove photos you no longer need in Settings → Storage.",
    );

    const rate = setup({ limits: { uploadsPerMinute: 1 } });
    await rate.upload(post(FAKE_JPEG as Uint8Array<ArrayBuffer>));
    const limited = await rate.upload(post(FAKE_JPEG as Uint8Array<ArrayBuffer>));
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
  });
});

describe("GET /media/<id>", () => {
  async function uploaded(t: ReturnType<typeof setup>): Promise<string> {
    const body = (await (await t.upload(post(FAKE_JPEG as Uint8Array<ArrayBuffer>))).json()) as {
      id: string;
    };
    return body.id;
  }
  const get = (id: string, size = "m") => new Request(`${ORIGIN}/media/${id}?size=${size}`);

  it("local store: streams the size asked for to its owner, cached privately", async () => {
    const t = setup();
    const id = await uploaded(t);
    const res = await t.serve(get(id, "s"), id);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("cache-control")).toBe("private, max-age=3600");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await res.arrayBuffer()).byteLength).toBe(1000);
    // An unknown size falls back to the medium one rather than failing.
    expect((await t.serve(get(id, "xl"), id)).status).toBe(200);
  });

  it("R2-like store: 302 to the presigned URL, cached privately until shortly before it expires", async () => {
    const t = setup();
    t.store.signedBase = "https://bucket.account.r2.cloudflarestorage.com";
    const id = await uploaded(t);
    const res = await t.serve(get(id, "l"), id);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toMatch(
      /^https:\/\/bucket\.account\.r2\.cloudflarestorage\.com\/u\/alice\/.+\/l\.webp$/,
    );
    const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get("cache-control") ?? "")?.[1]);
    expect(res.headers.get("cache-control")).toMatch(/^private, max-age=\d+$/);
    expect(maxAge).toBeGreaterThan(3000);
    expect(maxAge).toBeLessThanOrEqual(3540);
  });

  it("another user's photo, an unknown id or a malformed one: the same 404; no session: 401", async () => {
    const t = setup();
    const id = await uploaded(t);
    t.signIn("bob");
    const theirs = await t.serve(get(id), id);
    expect(theirs.status).toBe(404);
    expect(theirs.headers.get("cache-control")).toBe("no-store");
    expect((await t.serve(get(crypto.randomUUID()), crypto.randomUUID())).status).toBe(404);
    expect((await t.serve(get("../../etc/passwd"), "../../etc/passwd")).status).toBe(404);
    t.signIn(null);
    expect((await t.serve(get(id), id)).status).toBe(401);
  });
});

describe("DELETE /api/media/<id>", () => {
  const del = (id: string, headers: Record<string, string> = { origin: ORIGIN }) =>
    new Request(`${ORIGIN}/api/media/${id}`, { method: "DELETE", headers });
  async function uploadedId(t: ReturnType<typeof setup>): Promise<string> {
    const body = (await (await t.upload(post(FAKE_JPEG as Uint8Array<ArrayBuffer>))).json()) as {
      id: string;
    };
    return body.id;
  }

  it("discards the owner's unsaved upload (204); saved, foreign or unknown: 404; 401 / 403 first", async () => {
    const t = setup();
    const id = await uploadedId(t);
    expect((await t.discard(del(id, {}), id)).status).toBe(403);
    expect((await t.discard(del(id, { origin: "https://evil.example" }), id)).status).toBe(403);
    t.signIn("bob");
    expect((await t.discard(del(id), id)).status).toBe(404);
    t.signIn(null);
    expect((await t.discard(del(id), id)).status).toBe(401);
    t.signIn("alice");
    expect(t.store.objects.size).toBe(3);
    const res = await t.discard(del(id), id);
    expect(res.status).toBe(204);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(t.store.objects.size).toBe(0);
    expect((await t.discard(del(id), id)).status).toBe(404);
    expect((await t.discard(del("../x"), "../x")).status).toBe(404);

    const saved = await uploadedId(t);
    const rec = await t.services.records.upsert(
      "alice",
      { kind: "user", detail: "dashboard" },
      {
        packType: "recipes",
        data: {
          title: "Dal",
          ingredients: [{ item: "lentils" }],
          instructions: ["Simmer."],
          photo: { src: `/media/${saved}`, alt: "Dal" },
        },
      },
    );
    expect(rec.ok).toBe(true);
    expect((await t.discard(del(saved), saved)).status).toBe(404);
    expect(t.store.objects.size).toBe(3);
  });
});

describe("DELETE does not reset the upload limit", () => {
  it("31 upload + discard cycles in a minute: the 31st upload is 429", async () => {
    const t = setup();
    for (let i = 0; i < 30; i++) {
      const res = await t.upload(post(FAKE_JPEG as Uint8Array<ArrayBuffer>));
      expect(res.status).toBe(201);
      const { id } = (await res.json()) as { id: string };
      const gone = await t.discard(
        new Request(`${ORIGIN}/api/media/${id}`, { method: "DELETE", headers: { origin: ORIGIN } }),
        id,
      );
      expect(gone.status).toBe(204);
    }
    expect((await t.upload(post(FAKE_JPEG as Uint8Array<ArrayBuffer>))).status).toBe(429);
  });
});

describe("GET /api/cron/media-gc", () => {
  const cron = (auth?: string) =>
    new Request(`${ORIGIN}/api/cron/media-gc`, { headers: auth ? { authorization: auth } : {} });

  it("needs CRON_SECRET as a bearer token; refuses everything when it is unset", async () => {
    const t = setup();
    const calls: string[] = [];
    const media = {
      collectGarbage: async (u: string) => {
        calls.push(u);
        return { deleted: 0, freedBytes: 0, failed: 0, deferred: 0, reattached: 0, attempts: 0 };
      },
    };
    const gc = (secret: string | undefined) =>
      createMediaGcHandler({
        cronSecret: () => secret,
        listUserIds: async () => ["alice"],
        media: () => media as unknown as typeof t.media,
      });
    expect((await gc(undefined)(cron("Bearer "))).status).toBe(401);
    expect((await gc(undefined)(cron())).status).toBe(401);
    expect((await gc("s3cret-s3cret-s3cret")(cron("Bearer wrong"))).status).toBe(401);
    expect((await gc("s3cret-s3cret-s3cret")(cron("s3cret-s3cret-s3cret"))).status).toBe(401);
    expect(calls).toEqual([]);
    expect((await gc("s3cret-s3cret-s3cret")(cron("Bearer s3cret-s3cret-s3cret"))).status).toBe(200);
    expect(calls).toEqual(["alice"]);
  });

  it("collects each user's garbage, bounded per run, rotating the start day by day; one failure doesn't stop it", async () => {
    const t = setup();
    // A real unsaved upload past the 24 h is collected.
    await t.upload(post(FAKE_JPEG as Uint8Array<ArrayBuffer>));
    t.clock.advance(25 * 3_600_000);
    const real = createMediaGcHandler({
      cronSecret: () => "s3cret-s3cret-s3cret",
      listUserIds: async () => ["alice", "bob"],
      media: () => t.media,
    });
    const body = (await (await real(cron("Bearer s3cret-s3cret-s3cret"))).json()) as Record<string, number>;
    expect(body).toMatchObject({ users: 2, deleted: 1, freedBytes: 3000, errors: 0, of: 2 });
    expect(t.store.objects.size).toBe(0);

    const seen: string[] = [];
    const flaky = {
      collectGarbage: async (u: string) => {
        seen.push(u);
        if (u === "u1") throw new Error("store down");
        return { deleted: 0, freedBytes: 0, failed: 0, deferred: 0, reattached: 0, attempts: 0 };
      },
    };
    const day = 86_400_000;
    const bounded = (now: number) =>
      createMediaGcHandler({
        cronSecret: () => "s3cret-s3cret-s3cret",
        listUserIds: async () => ["u0", "u1", "u2", "u3", "u4"],
        media: () => flaky as unknown as typeof t.media,
        maxUsers: 2,
        now: () => now,
      });
    const r1 = (await (await bounded(0)(cron("Bearer s3cret-s3cret-s3cret"))).json()) as Record<
      string,
      number
    >;
    expect(r1).toMatchObject({ users: 2, errors: 1, of: 5 });
    await bounded(day)(cron("Bearer s3cret-s3cret-s3cret"));
    await bounded(2 * day)(cron("Bearer s3cret-s3cret-s3cret"));
    expect(seen).toEqual(["u0", "u1", "u2", "u3", "u4", "u0"]);
  });
});
