// ActionHandler (spec 05 §3): turns a ViewAction into side effects through injected dependencies,
// so the logic is testable and the renderers stay pure.
import type { ViewAction } from "@core/domain";
import { getField } from "@core/domain/client";
import { scalarText } from "@/lib/view-utils/format";
import { safeHref } from "@/lib/view-utils/links";
import { defaultDetailHref, type ViewRecord } from "./types";

export type ActionOutcome = { ok: true; message?: string } | { ok: false; error: { message: string } };

export interface ActionDeps {
  navigate: (href: string) => void;
  openExternal: (href: string) => void;
  patchField: (recordId: string, fieldRef: string, value: unknown) => Promise<ActionOutcome>;
  archive: (recordId: string) => Promise<ActionOutcome>;
  copy: (text: string) => Promise<void>;
  confirm: (message: { title: string; description: string; confirmLabel: string }) => Promise<boolean>;
  notify: (kind: "success" | "error", message: string) => void;
  detailHref?: (record: ViewRecord) => string;
}

/** `{{title}}` → the record title (other placeholders are left as typed). */
export function interpolatePrompt(prompt: string, record: ViewRecord): string {
  const title = record.title ?? "";
  return prompt.replaceAll("{{title}}", title);
}

/** Value a patch_field action writes: toggles flip the current boolean, otherwise the configured value. */
export function patchValue(
  action: Extract<ViewAction, { type: "patch_field" }>,
  record: ViewRecord,
): unknown {
  if ("toggle" in action) return getField(record.data, action.field) !== true;
  return action.value;
}

export function createActionHandler(deps: ActionDeps) {
  return async function handle(action: ViewAction, record: ViewRecord): Promise<void> {
    switch (action.type) {
      case "open_detail":
        deps.navigate((deps.detailHref ?? defaultDetailHref)(record));
        return;
      case "open_url": {
        const href = safeHref(getField(record.data, action.field));
        if (href) deps.openExternal(href);
        else deps.notify("error", "This record has no valid web link.");
        return;
      }
      case "patch_field": {
        const res = await deps.patchField(record.id, action.field, patchValue(action, record));
        if (!res.ok) deps.notify("error", res.error.message);
        return;
      }
      case "trigger_mcp_prompt": {
        const text = interpolatePrompt(action.prompt, record);
        try {
          await deps.copy(text);
          deps.notify("success", "Prompt copied. Paste it into your AI assistant.");
        } catch {
          deps.notify("error", "Could not copy to the clipboard.");
        }
        return;
      }
      case "delete": {
        const name = record.title ?? scalarText(record.data.name) ?? "this record";
        const yes = await deps.confirm({
          title: `Archive ${name}?`,
          description: "It disappears from collections. You can restore it from its page or undo it.",
          confirmLabel: "Archive",
        });
        if (!yes) return;
        const res = await deps.archive(record.id);
        if (res.ok) deps.notify("success", `Archived ${name}.`);
        else deps.notify("error", res.error.message);
        return;
      }
      default:
        return;
    }
  };
}
