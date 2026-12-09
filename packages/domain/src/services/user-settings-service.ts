// UserSettingsService (E2E review): per-user, pack-independent settings — currently only the
// opt-in for approving pending changes from an MCP Apps chat card (`allowChatApprovals`).
import type { UserSettings } from "../ports.ts";
import { err, ok, type Result } from "./result.ts";
import { runService, type ServiceDeps, validationFailed } from "./support.ts";

export interface UserSettingsUpdate {
  allowChatApprovals?: boolean;
}

export class UserSettingsService {
  constructor(private readonly deps: ServiceDeps) {}

  private run<T>(fn: () => Promise<Result<T>>): Promise<Result<T>> {
    return runService(this.deps.packs, fn);
  }

  /** The user's settings (defaults when never saved: `allowChatApprovals: false`). */
  get(userId: string): Promise<Result<UserSettings>> {
    return this.run(async () => ok(await this.deps.uow.forTenant(userId, (r) => r.userSettings.get())));
  }

  /** Changes only the given keys; returns the saved settings. */
  update(userId: string, input: UserSettingsUpdate): Promise<Result<UserSettings>> {
    return this.run(async () => {
      if (input.allowChatApprovals !== undefined && typeof input.allowChatApprovals !== "boolean") {
        return err(
          validationFailed(
            [
              {
                path: "/allowChatApprovals",
                code: "invalid_type",
                message: "allowChatApprovals must be a boolean.",
                expected: "boolean",
              },
            ],
            "Fix the listed settings and save again.",
          ),
        );
      }
      const patch: Partial<UserSettings> = {};
      if (input.allowChatApprovals !== undefined) patch.allowChatApprovals = input.allowChatApprovals;
      return ok(await this.deps.uow.forTenant(userId, (r) => r.userSettings.update(patch)));
    });
  }
}
