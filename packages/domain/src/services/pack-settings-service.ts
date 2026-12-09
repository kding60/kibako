// PackSettingsService (spec 03 §4.5): per-user pack enablement and capture-mode override.
import type { CaptureMode, PackSetting } from "../ports.ts";
import { err, ok, type Result } from "./result.ts";
import { requirePack, runService, type ServiceDeps, validationFailed } from "./support.ts";

export interface PackSettingsView {
  packType: string;
  displayName: string;
  description: string;
  icon: string;
  enabled: boolean;
  /** Effective base mode: the user's setting, else the pack default. */
  captureMode: CaptureMode;
  defaultCaptureMode: CaptureMode;
  /** True when the user picked a capture mode (false = following the pack default). */
  captureModeOverridden: boolean;
}

export interface PackSettingsUpdate {
  enabled?: boolean;
  /** `null` = follow the pack default again. */
  captureMode?: CaptureMode | null;
}

const CAPTURE_MODES: readonly CaptureMode[] = ["auto", "suggest", "explicit"];

export class PackSettingsService {
  constructor(private readonly deps: ServiceDeps) {}

  private run<T>(fn: () => Promise<Result<T>>): Promise<Result<T>> {
    return runService(this.deps.packs, fn);
  }

  list(userId: string): Promise<Result<{ packs: PackSettingsView[] }>> {
    return this.run(async () => {
      const all = await this.deps.uow.forTenant(userId, (r) => r.packSettings.listAll());
      return ok({ packs: this.deps.packs.list().map((p) => this.view(p.type, all[p.type] ?? null)) });
    });
  }

  update(userId: string, packType: string, input: PackSettingsUpdate): Promise<Result<PackSettingsView>> {
    return this.run(async () => {
      const pack = requirePack(this.deps.packs, packType);
      const errors = [];
      if (input.enabled !== undefined && typeof input.enabled !== "boolean") {
        errors.push({ path: "/enabled", code: "invalid_type", message: "enabled must be a boolean." });
      }
      if (
        input.captureMode !== undefined &&
        input.captureMode !== null &&
        !CAPTURE_MODES.includes(input.captureMode)
      ) {
        errors.push({
          path: "/captureMode",
          code: "invalid_value",
          message: "captureMode must be auto, suggest, explicit or null.",
          expected: '"auto" | "suggest" | "explicit" | null',
        });
      }
      if (errors.length > 0) return err(validationFailed(errors, "Fix the listed settings and save again."));
      const patch: Partial<PackSetting> = {};
      if (input.enabled !== undefined) patch.enabled = input.enabled;
      if (input.captureMode !== undefined) patch.captureMode = input.captureMode;
      const saved = await this.deps.uow.forTenant(userId, async (r) => {
        await r.packSettings.upsert(pack.type, patch);
        return r.packSettings.get(pack.type);
      });
      return ok(this.view(pack.type, saved));
    });
  }

  private view(packType: string, setting: PackSetting | null): PackSettingsView {
    const pack = this.deps.packs.require(packType);
    return {
      packType: pack.type,
      displayName: pack.displayName,
      description: pack.description,
      icon: pack.icon,
      enabled: setting?.enabled ?? true,
      captureMode: setting?.captureMode ?? pack.captureMode,
      defaultCaptureMode: pack.captureMode,
      captureModeOverridden: (setting?.captureMode ?? null) !== null,
    };
  }
}
