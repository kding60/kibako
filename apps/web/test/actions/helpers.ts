import { vi } from "vitest";

// Shared mocks for server-action tests: the session/container seams and Next's cache API.
export const user = { id: "user-1", name: "Ada", email: "ada@example.com" };

export const services = {
  records: { upsert: vi.fn(), patchField: vi.fn(), archive: vi.fn(), restore: vi.fn() },
  history: { revert: vi.fn() },
  pending: { approve: vi.fn(), reject: vi.fn(), approveAll: vi.fn() },
  views: { saveOverride: vi.fn(), resetOverride: vi.fn() },
  packSettings: { update: vi.fn() },
  userSettings: { update: vi.fn() },
};

export const requireUser = vi.fn(async () => user);
export const revalidatePath = vi.fn();

export const USER = { kind: "user", detail: "dashboard" };
