// Settings → Storage (spec 07 §5): the quiet meter, what is held for undo and when it is freed,
// and removing a photo from its record (confirmed; an undoable edit).
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaUsageDto } from "@/lib/media/messages";

const mediaActions = vi.hoisted(() => ({ removePhotoAction: vi.fn() }));
const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/actions/media", () => mediaActions);

const { StorageSettings } = await import("@/components/app/storage-settings");
const MB = 1024 * 1024;
const ID = "0b9e5c1a-3f4d-4e8a-9c2b-7d6e5f4a3b21";

const usage = (over: Partial<MediaUsageDto> = {}): MediaUsageDto => ({
  usedBytes: 86 * MB,
  usedCount: 14,
  heldBytes: 12 * MB,
  heldCount: 3,
  unsavedBytes: 0,
  unsavedCount: 0,
  limitBytes: 200 * MB,
  nextReleaseAt: "2027-01-08T10:00:00.000Z",
  level: "ok",
  photosLeft: 478,
  holdDays: 30,
  ...over,
});

beforeEach(() => vi.clearAllMocks());

describe("Settings → Storage", () => {
  it("near the limit: one decimal, no 'room for about 0'; unsaved uploads get their own line", () => {
    const { container } = render(
      <StorageSettings
        usage={usage({
          usedBytes: 16.97 * MB,
          limitBytes: 17 * MB,
          level: "critical",
          photosLeft: 0,
          heldCount: 0,
          heldBytes: 0,
          unsavedCount: 2,
          unsavedBytes: 1.5 * MB,
        })}
        largest={[]}
      />,
    );
    expect(container.querySelector("p.text-base")?.textContent).toBe("16.9 MB of 17.0 MB used, 14 photos");
    expect(screen.getByText(/almost full/).textContent).toContain("16.9 MB of 17.0 MB used");
    expect(screen.queryByText(/Room for about/)).toBeNull();
    expect(screen.getByText(/uploads not saved/).textContent).toBe(
      "2 uploads not saved to a recipe (1.5 MB), freed within a day.",
    );
  });

  it("an archived recipe's photo: no Remove, says to restore it; a missing thumbnail falls back", () => {
    const complete = vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
    try {
      const { container } = render(
        <StorageSettings
          usage={usage()}
          largest={[
            { id: ID, src: `/media/${ID}`, bytes: MB, recordId: "r1", recordTitle: "Dal", archived: true },
          ]}
        />,
      );
      expect(screen.queryByRole("button", { name: /Remove/ })).toBeNull();
      expect(
        screen.getByText(/^1(\.0)? MB, archived recipe\. Restore it to remove the photo\.$/),
      ).toBeInTheDocument();
      expect(container.querySelector("img")).toBeNull();
    } finally {
      complete.mockRestore();
    }
  });

  it("a quiet meter, the held photos (not counted) and when they are freed", () => {
    render(<StorageSettings usage={usage()} largest={[]} />);
    expect(screen.getByText(/of/).textContent).toMatch(/^86 MB of 200 MB used, 14 photos$/);
    const meter = screen.getByRole("meter", { name: "Photo storage used" });
    expect(meter).toHaveAttribute("aria-valuenow", "43");
    expect(meter).toHaveAttribute("aria-valuetext", "86 MB of 200 MB");
    expect(
      screen.getByText(
        /Another 12 MB \(3 photos you replaced or removed\) is kept so you can undo; it doesn't count, and is freed 30 days after the change, the first on 8 January 2027\./,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/No photos yet/)).toBeInTheDocument();
    expect(screen.queryByText(/almost full/)).toBeNull();
  });

  it("warns from 95 % in amber, and says it is full at the limit", () => {
    const { rerender } = render(
      <StorageSettings
        usage={usage({ usedBytes: 191 * MB, level: "critical", photosLeft: 37 })}
        largest={[]}
      />,
    );
    expect(screen.getByText(/almost full/).closest(".bg-pending-surface")).not.toBeNull();
    rerender(
      <StorageSettings usage={usage({ usedBytes: 200 * MB, level: "full", photosLeft: 0 })} largest={[]} />,
    );
    expect(screen.getByText(/Your photo storage is full \(200 MB\)/)).toBeInTheDocument();
    expect(screen.getByText(/No room for another photo/)).toBeInTheDocument();
  });

  it("lists the largest photos with links to their records; Remove asks, then takes it off the record", async () => {
    mediaActions.removePhotoAction.mockResolvedValue({ ok: true, recordId: "r1", revisionId: "v2" });
    render(
      <StorageSettings
        usage={usage()}
        largest={[
          {
            id: ID,
            src: `/media/${ID}`,
            bytes: 410 * 1024,
            recordId: "r1",
            recordTitle: "Pad Thai",
            archived: false,
          },
        ]}
      />,
    );
    expect(screen.getByRole("link", { name: "Pad Thai" })).toHaveAttribute("href", "/records/r1");
    expect(screen.getByText("410 KB")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove the photo from Pad Thai" }));
    expect(await screen.findByText("Remove the photo from Pad Thai?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove photo" }));
    await waitFor(() => expect(mediaActions.removePhotoAction).toHaveBeenCalledWith({ mediaId: ID }));
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(screen.queryByRole("link", { name: "Pad Thai" })).toBeNull();
  });
});
