import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireUser, revalidatePath, USER } from "./helpers";

const refresh = vi.fn();
vi.mock("@/lib/server/session", () => ({ requireUser: () => requireUser() }));
vi.mock("@/lib/server/container", () => ({ getLinkPreviewService: () => ({ refresh }) }));
vi.mock("next/cache", () => ({ revalidatePath: (...a: unknown[]) => revalidatePath(...a) }));

const { refreshLinkPreviewAction } = await import("@/lib/actions/link-previews");
const ID = "0b9d7d3e-6b8f-4f0e-9f59-2d5f0e3c9a11";

beforeEach(() => {
  refresh.mockReset();
  revalidatePath.mockReset();
});

describe("refreshLinkPreviewAction (spec 08 §3.2)", () => {
  it("is thin: the user, a parsed id, one service call as the user; then the page revalidates", async () => {
    refresh.mockResolvedValue({ ok: true, value: { view: { status: "ready" }, lastAttemptFailed: false } });
    expect(await refreshLinkPreviewAction(ID)).toEqual({ ok: true, status: "ready" });
    expect(refresh).toHaveBeenCalledWith("user-1", USER, ID);
    expect(revalidatePath).toHaveBeenCalled();
  });

  it("a failed attempt that kept the earlier preview says so (spec 08 §6)", async () => {
    refresh.mockResolvedValue({ ok: true, value: { view: { status: "ready" }, lastAttemptFailed: true } });
    expect(await refreshLinkPreviewAction(ID)).toEqual({
      ok: true,
      status: "ready",
      message: "That page couldn't be read just now. The link still works.",
    });
  });

  it("a malformed id never reaches the service", async () => {
    expect(await refreshLinkPreviewAction("  ")).toEqual({
      ok: false,
      message: "This record no longer exists.",
    });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("refusals become short sentences", async () => {
    refresh.mockResolvedValueOnce({ ok: false, error: { code: "RATE_LIMITED", retryAfterSeconds: 20 } });
    expect(await refreshLinkPreviewAction(ID)).toEqual({ ok: false, message: "Try again in 20 seconds." });
    refresh.mockResolvedValueOnce({ ok: false, error: { code: "RATE_LIMITED", retryAfterSeconds: 60 } });
    expect(await refreshLinkPreviewAction(ID)).toEqual({
      ok: false,
      message: "Too many previews fetched just now. Try again in a minute.",
    });
    refresh.mockResolvedValueOnce({ ok: false, error: { code: "NOT_FOUND", id: ID } });
    expect(await refreshLinkPreviewAction(ID)).toEqual({
      ok: false,
      message: "This record no longer exists.",
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
