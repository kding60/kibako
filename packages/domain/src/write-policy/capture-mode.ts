// Capture-mode resolution (ADR-8, spec 03 §3). Agents can tighten, never loosen.
import type { CaptureMode, PendingReason } from "../ports.ts";

export type RequestedMode = "auto" | "suggest";

export interface EffectiveCaptureMode {
  mode: "auto" | "suggest";
  /** Set whenever mode is "suggest": the reason recorded on the pending change. */
  reason?: PendingReason;
}

/**
 * base = userSetting ?? packDefault
 * - explicit: auto only if the agent asserts the user explicitly asked (requested "auto"); else suggest (explicit_pack)
 * - suggest:  always suggest (capture_mode_suggest); requesting "auto" cannot loosen it
 * - auto:     suggest if the agent asks for it (capture_mode_suggest), else auto
 */
export function effectiveCaptureMode(
  packDefault: CaptureMode,
  userSetting: CaptureMode | null,
  requested?: RequestedMode,
): EffectiveCaptureMode {
  const base = userSetting ?? packDefault;
  switch (base) {
    case "explicit":
      return requested === "auto" ? { mode: "auto" } : { mode: "suggest", reason: "explicit_pack" };
    case "suggest":
      return { mode: "suggest", reason: "capture_mode_suggest" };
    case "auto":
      return requested === "suggest" ? { mode: "suggest", reason: "capture_mode_suggest" } : { mode: "auto" };
  }
}
