// The photo control (spec 07, forms): upload states, prefilled description, errors that never cost
// the rest of the form, storage notices, and keyboard / screen-reader basics. Uploads go through the
// injected prepare/upload seams (jsdom has no image decoding or XHR upload).
import { packJsonSchema } from "@core/domain";
import { recipesPack } from "@core/packs";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PhotoFieldOptions } from "@/components/app/photo-field";
import type { UploadHandle } from "@/lib/media/client";
import {
  formatBytes,
  formatUsage,
  type MediaUsageDto,
  mediaErrorMessage,
  storageFullMessage,
  type UploadResponse,
} from "@/lib/media/messages";
import { resolveFormSections } from "@/lib/view-utils/form-layout";

const actions = vi.hoisted(() => ({ createRecordAction: vi.fn(), updateRecordAction: vi.fn() }));
const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/actions/records", () => actions);

const { SchemaForm } = await import("@/components/app/schema-form");
const { EditRecordForm } = await import("@/components/app/record-edit");

const schema = packJsonSchema(recipesPack.schema) as Record<string, unknown>;
const sections = resolveFormSections(schema, recipesPack.view.form);
const ID = "0b9e5c1a-3f4d-4e8a-9c2b-7d6e5f4a3b21";
const NEW_ID = "5f0c2a9e-1b3d-4c6e-8f7a-9b0c1d2e3f4a";
const MB = 1024 * 1024;

const usage = (usedMb: number, level: MediaUsageDto["level"] = "ok"): MediaUsageDto => ({
  usedBytes: usedMb * MB,
  usedCount: 10,
  heldBytes: 0,
  heldCount: 0,
  unsavedBytes: 0,
  unsavedCount: 0,
  limitBytes: 200 * MB,
  nextReleaseAt: null,
  level,
  photosLeft: Math.floor(((200 - usedMb) * MB) / (244 * 1024)),
  holdDays: 30,
});

/** A controllable upload: progress(f), then resolve(response). */
function fakeUpload() {
  let progress: (f: number) => void = () => {};
  let resolve: (r: UploadResponse) => void = () => {};
  const abort = vi.fn();
  const upload = vi.fn((_blob: Blob, onProgress: (f: number) => void): UploadHandle => {
    progress = onProgress;
    return { done: new Promise<UploadResponse>((r) => (resolve = r)), abort };
  });
  return {
    upload,
    abort,
    progress: (f: number) => act(() => progress(f)),
    finish: async (r: UploadResponse) => {
      await act(async () => resolve(r));
    },
  };
}

const prepare = vi.fn(async (file: Blob) => ({ ok: true as const, blob: file, width: 2400, height: 1600 }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal(
    "URL",
    Object.assign(URL, { createObjectURL: vi.fn(() => "blob:preview"), revokeObjectURL: vi.fn() }),
  );
});
afterEach(() => vi.unstubAllGlobals());

function newForm(photos: Partial<PhotoFieldOptions> & { usage?: MediaUsageDto | null } = {}) {
  const onSubmit = vi.fn();
  render(
    <SchemaForm
      schema={schema}
      sections={sections}
      initialValues={{}}
      submitLabel="Add recipe"
      onSubmit={onSubmit}
      photos={{ usage: null, titleField: "title", prepare, ...photos }}
    />,
  );
  return onSubmit;
}

const pick = (name = "dish.jpg") => {
  const input = document.querySelector<HTMLInputElement>("input[type=file]:not([capture])");
  if (!input) throw new Error("no file input");
  fireEvent.change(input, { target: { files: [new File(["x"], name, { type: "image/jpeg" })] } });
};

describe("photo control: upload", () => {
  it("drop zone → preparing → progress → done: preview, description prefilled with the title, focus on it", async () => {
    const up = fakeUpload();
    const onSubmit = newForm({ upload: up.upload });
    fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: "Pad Thai" } });
    const group = screen.getByRole("group", { name: "Photo" });
    expect(within(group).getByRole("button", { name: /Choose a photo/ })).toBeInTheDocument();
    expect(within(group).getByText(/location and camera details are removed/)).toBeInTheDocument();
    // On a phone the camera opens straight away; the plain picker stays.
    expect(document.querySelector("input[type=file][capture='environment']")).not.toBeNull();

    pick();
    await waitFor(() => expect(up.upload).toHaveBeenCalledTimes(1));
    up.progress(0.42);
    const bar = screen.getByRole("progressbar", { name: "Upload progress" });
    expect(bar).toHaveAttribute("aria-valuenow", "42");
    expect(screen.getByText("Uploading, 42%")).toHaveAttribute("aria-live", "polite");
    expect(screen.getByRole("button", { name: "Cancel upload" })).toBeInTheDocument();
    up.progress(1);
    expect(screen.getByText("Finishing…")).toBeInTheDocument();

    await up.finish({
      ok: true,
      id: NEW_ID,
      src: `/media/${NEW_ID}`,
      width: 1600,
      height: 1067,
      usage: usage(10),
    });
    const alt = screen.getByLabelText(/^Describe the photo/);
    expect(alt).toHaveValue("Pad Thai");
    expect(alt).toHaveAttribute("aria-required", "true");
    expect(alt).toHaveAttribute("name", "photo/alt");
    expect(alt).toHaveFocus();
    expect(screen.getByRole("img", { name: /Current photo: Pad Thai/ })).toHaveAttribute(
      "src",
      `/media/${NEW_ID}?size=s`,
    );
    expect(screen.getByText("New photo. It's kept when you save.")).toBeInTheDocument();

    // The description follows the title until it is edited by hand.
    fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: "Weeknight Pad Thai" } });
    expect(screen.getByLabelText(/^Describe the photo/)).toHaveValue("Weeknight Pad Thai");
    fireEvent.change(screen.getByLabelText(/^Describe the photo/), {
      target: { value: "Pad thai with lime" },
    });
    fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: "Pad Thai" } });
    expect(screen.getByLabelText(/^Describe the photo/)).toHaveValue("Pad thai with lime");

    fireEvent.click(screen.getByRole("button", { name: "Add recipe" }));
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({
      title: "Pad Thai",
      photo: { src: `/media/${NEW_ID}`, alt: "Pad thai with lime" },
    });
  });

  it("a refused upload says why (the owner's copy at the limit), keeps what was typed, and the form still saves", async () => {
    const up = fakeUpload();
    const onSubmit = newForm({ upload: up.upload, usage: usage(200, "full") });
    // At the limit the notice is already there before trying.
    expect(
      screen.getByText(/Your photo storage is full \(200 MB\)\. Remove photos you no longer need in/),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Settings → Storage" })).toHaveAttribute(
      "href",
      "/settings#storage",
    );
    fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: "Dal" } });
    pick();
    await waitFor(() => expect(up.upload).toHaveBeenCalled());
    await up.finish({
      ok: false,
      error: { code: "QUOTA_EXCEEDED", message: storageFullMessage(200 * MB), usage: usage(200, "full") },
    });
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(
      "Your photo storage is full (200 MB). Remove photos you no longer need in Settings → Storage.",
    );
    expect(alert).toHaveTextContent("you can still save it");
    expect(screen.getByLabelText(/^Title/)).toHaveValue("Dal");
    expect(screen.getByRole("button", { name: /Choose a photo/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add recipe" }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]?.[0]).not.toHaveProperty("photo");
  });

  it("replacing or removing its own unsaved upload discards it on the server; the alert links to Storage", async () => {
    const up = fakeUpload();
    const discard = vi.fn();
    newForm({ upload: up.upload, discard });
    const other = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
    pick();
    await waitFor(() => expect(up.upload).toHaveBeenCalledTimes(1));
    await up.finish({
      ok: true,
      id: NEW_ID,
      src: `/media/${NEW_ID}`,
      width: 1600,
      height: 1067,
      usage: usage(10),
    });
    expect(discard).not.toHaveBeenCalled();
    pick();
    await waitFor(() => expect(up.upload).toHaveBeenCalledTimes(2));
    await up.finish({
      ok: true,
      id: other,
      src: `/media/${other}`,
      width: 1600,
      height: 1067,
      usage: usage(11),
    });
    expect(discard).toHaveBeenCalledWith(`/media/${NEW_ID}`);
    fireEvent.click(screen.getByRole("button", { name: "Remove photo" }));
    expect(discard).toHaveBeenLastCalledWith(`/media/${other}`);
    expect(discard).toHaveBeenCalledTimes(2);

    pick();
    await waitFor(() => expect(up.upload).toHaveBeenCalledTimes(3));
    await up.finish({
      ok: false,
      error: { code: "QUOTA_EXCEEDED", message: storageFullMessage(200 * MB), usage: usage(200, "full") },
    });
    expect(
      within(screen.getByRole("alert")).getByRole("link", { name: "Settings → Storage" }),
    ).toHaveAttribute("href", "/settings#storage");
  });

  it("a file the browser cannot read never reaches the server", async () => {
    const up = fakeUpload();
    newForm({
      upload: up.upload,
      prepare: vi.fn(async () => ({
        ok: false as const,
        message: "That file isn't a photo this browser can read.",
      })),
    });
    pick("notes.heic");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "That file isn't a photo this browser can read.",
    );
    expect(up.upload).not.toHaveBeenCalled();
  });

  it("drop a file on the zone to upload it", async () => {
    const up = fakeUpload();
    newForm({ upload: up.upload });
    const zone = screen.getByText(/Drop a photo here/).closest("[data-pointer] > div") as HTMLElement;
    const file = new File(["x"], "dish.png", { type: "image/png" });
    fireEvent.dragEnter(zone, { dataTransfer: { types: ["Files"], files: [file] } });
    expect(zone).toHaveAttribute("data-dragging", "true");
    fireEvent.drop(zone, { dataTransfer: { types: ["Files"], files: [file] } });
    await waitFor(() => expect(up.upload).toHaveBeenCalledTimes(1));
  });
});

describe("photo control: the edit page", () => {
  const padThai = {
    title: "Pad Thai",
    ingredients: [{ item: "rice noodles" }],
    instructions: ["Soak the noodles."],
    tags: [],
    bookmarked: false,
    photo: {
      src: `/media/${ID}`,
      alt: "Pad thai with lime",
      credit: { author: "Jane Doe", license: "CC BY 2.0", source_url: "https://example.com/p" },
    },
  };
  const edit = (photos: {
    usage: MediaUsageDto | null;
    upload?: PhotoFieldOptions["upload"];
    discard?: PhotoFieldOptions["discard"];
  }) =>
    render(
      <EditRecordForm
        recordId="r1"
        packType="recipes"
        title="Pad Thai"
        schema={schema}
        sections={sections}
        data={padThai}
        photos={{ ...photos, titleField: "title", prepare }}
      />,
    );

  it("shows the current photo with its description and credit; Remove sends photo: null (undoable)", async () => {
    actions.updateRecordAction.mockResolvedValue({
      ok: true,
      recordId: "r1",
      revisionId: "v2",
      changedFields: ["photo"],
    });
    const discard = vi.fn();
    edit({ usage: usage(20), discard });
    expect(screen.getByRole("img", { name: "Current photo: Pad thai with lime" })).toHaveAttribute(
      "src",
      `/media/${ID}?size=s`,
    );
    expect(screen.getByLabelText(/^Describe the photo/)).toHaveValue("Pad thai with lime");
    expect(screen.getByText("Credit: Jane Doe, CC BY 2.0")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove photo" }));
    // A saved photo is removed by saving (undoable), never discarded on the server.
    expect(discard).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Choose a photo/ })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(actions.updateRecordAction).toHaveBeenCalledTimes(1));
    expect(actions.updateRecordAction.mock.calls[0]?.[0]).toEqual({
      packType: "recipes",
      id: "r1",
      patch: { photo: null },
    });
  });

  it("Replace keeps the description, drops the old credit", async () => {
    actions.updateRecordAction.mockResolvedValue({
      ok: true,
      recordId: "r1",
      revisionId: "v2",
      changedFields: ["photo"],
    });
    const up = fakeUpload();
    edit({ usage: usage(20), upload: up.upload });
    expect(screen.getByRole("button", { name: /Replace photo/ })).toBeInTheDocument();
    pick();
    await waitFor(() => expect(up.upload).toHaveBeenCalled());
    await up.finish({
      ok: true,
      id: NEW_ID,
      src: `/media/${NEW_ID}`,
      width: 1600,
      height: 1067,
      usage: usage(21),
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(actions.updateRecordAction).toHaveBeenCalledTimes(1));
    expect(actions.updateRecordAction.mock.calls[0]?.[0].patch).toEqual({
      photo: { src: `/media/${NEW_ID}`, alt: "Pad thai with lime" },
    });
  });

  it("a stored photo that failed before hydration shows the fallback, not a broken image", () => {
    const complete = vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
    try {
      edit({ usage: null });
      expect(screen.queryByRole("img", { name: /Current photo/ })).toBeNull();
      expect(screen.getByText("No preview for this photo. Replace it or remove it.")).toBeInTheDocument();
    } finally {
      complete.mockRestore();
    }
  });

  it("a server error on the description is shown on it and focused", async () => {
    actions.updateRecordAction.mockResolvedValue({
      ok: false,
      error: {
        code: "VALIDATION_FAILED",
        message: "Not saved",
        fieldErrors: [{ path: "/photo/alt", message: "Describe the photo in a few words." }],
      },
    });
    edit({ usage: null });
    fireEvent.change(screen.getByLabelText(/^Describe the photo/), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(screen.getByLabelText(/^Describe the photo/)).toHaveAttribute("aria-invalid", "true"),
    );
    // Focus moves in an effect after the error renders; under load that can be a tick later.
    await waitFor(() => expect(screen.getByLabelText(/^Describe the photo/)).toHaveFocus());
    expect(screen.getAllByText("Describe the photo in a few words.").length).toBeGreaterThan(0);
  });
});

describe("storage notices and copy (spec 07 §5)", () => {
  it("nothing below 80 %, a quiet line from 80 %, an amber box from 95 %", () => {
    const { rerender } = render(
      <SchemaForm
        schema={schema}
        sections={sections}
        initialValues={{}}
        submitLabel="Add"
        onSubmit={() => {}}
        photos={{ usage: usage(150) }}
      />,
    );
    expect(screen.queryByText(/photo storage/)).toBeNull();
    rerender(
      <SchemaForm
        schema={schema}
        sections={sections}
        initialValues={{}}
        submitLabel="Add"
        onSubmit={() => {}}
        photos={{ usage: usage(172, "warn") }}
      />,
    );
    expect(screen.getByText(/You've used 172 MB of 200 MB of photo storage/)).toBeInTheDocument();
    expect(screen.getByText(/You've used/).closest(".bg-pending-surface")).toBeNull();
    rerender(
      <SchemaForm
        schema={schema}
        sections={sections}
        initialValues={{}}
        submitLabel="Add"
        onSubmit={() => {}}
        photos={{ usage: usage(192, "critical") }}
      />,
    );
    const box = screen.getByText(
      /Your photo storage is almost full: 192\.0 MB of 200\.0 MB used, room for about 33 more/,
    );
    expect(box.closest(".bg-pending-surface")).not.toBeNull();
  });

  it("messages: sizes in MB, the full copy, and every rejection says what to do", () => {
    expect(formatBytes(86 * MB)).toBe("86 MB");
    expect(formatBytes(1.44 * MB)).toBe("1.4 MB");
    expect(formatBytes(640 * 1024)).toBe("640 KB");
    // Within 10 % of the limit: one decimal, the used side rounded down; never "17 MB of 17 MB".
    expect(formatUsage(16.97 * MB, 17 * MB)).toEqual({ used: "16.9 MB", limit: "17.0 MB" });
    expect(formatUsage(150 * MB, 200 * MB)).toEqual({ used: "150 MB", limit: "200 MB" });
    expect(formatUsage(17 * MB, 17 * MB)).toEqual({ used: "17 MB", limit: "17 MB" });
    expect(storageFullMessage(200 * MB)).toBe(
      "Your photo storage is full (200 MB). Remove photos you no longer need in Settings → Storage.",
    );
    for (const reason of [
      "empty",
      "too_large",
      "unsupported_type",
      "undecodable",
      "too_many_pixels",
      "too_small",
    ] as const) {
      const m = mediaErrorMessage({ code: "MEDIA_REJECTED", reason, maxBytes: 4 * MB, minEdge: 200 });
      expect(m).toMatch(/\.$/);
      expect(m.length).toBeGreaterThan(20);
    }
    expect(mediaErrorMessage({ code: "RATE_LIMITED", retryAfterSeconds: 12 })).toMatch(/12 seconds/);
  });
});
