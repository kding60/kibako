import { beforeEach, describe, expect, it, vi } from "vitest";

const signOut = vi.fn(async () => ({ success: true }));
const requestHeaders = new Headers({ cookie: "better-auth.session_token=abc" });
const redirect = vi.fn((path: string): never => {
  throw new Error(`NEXT_REDIRECT:${path}`);
});

vi.mock("@/lib/server/auth", () => ({ getAuth: () => ({ api: { signOut } }), SIGN_IN_PATH: "/sign-in" }));
vi.mock("next/headers", () => ({ headers: async () => requestHeaders }));
vi.mock("next/navigation", () => ({ redirect: (p: string) => redirect(p) }));

const { signOutAction } = await import("@/lib/actions/auth");

beforeEach(() => {
  signOut.mockClear();
  redirect.mockClear();
});

describe("signOutAction", () => {
  it("revokes the session with the request's cookies, then redirects to /sign-in", async () => {
    await expect(signOutAction()).rejects.toThrow("NEXT_REDIRECT:/sign-in");
    expect(signOut).toHaveBeenCalledWith({ headers: requestHeaders });
    expect(redirect).toHaveBeenCalledWith("/sign-in");
  });

  it("does not redirect if revoking the session fails (the error surfaces instead)", async () => {
    signOut.mockRejectedValueOnce(new Error("db down"));
    await expect(signOutAction()).rejects.toThrow("db down");
    expect(redirect).not.toHaveBeenCalled();
  });
});
