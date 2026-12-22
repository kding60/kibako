// Plain-data props shared by every renderer. Renderers never fetch: the page (or the MCP preview
// builder in M5) passes records + a Zod-validated ViewConfig slice + optional action callbacks.
import type { ViewAction } from "@core/domain";

/** The record shape renderers need (a subset of RecordSummary; dates may be Date or ISO strings). */
export interface ViewRecord {
  id: string;
  packType: string;
  title?: string;
  status?: "active" | "archived";
  data: Record<string, unknown>;
  createdAt?: Date | string;
  updatedAt?: Date | string;
  /**
   * A cover from a public catalogue (Shelf books and shows): an https image on the provider's host,
   * loaded by the browser from there. Cards show it beside the text.
   */
  coverImage?: string;
  /** Active records this one is connected to, either direction (only when the view shows them). */
  connections?: ViewConnection[];
}

export interface ViewConnection {
  id: string;
  packType: string;
  title: string;
  note: string | null;
}

/**
 * Interaction hooks for collection renderers. Everything is optional: without `onAction` the
 * renderer is static (buttons that need JS render disabled), which is what server / static HTML
 * rendering (MCP preview card, M5) uses.
 */
export interface ViewActions {
  /** Detail URL for a record; `open_detail` buttons and table rows link to it. Default `/records/<id>`. */
  detailHref?: (record: ViewRecord) => string;
  /** Run a non-link action (patch_field, trigger_mcp_prompt, delete). */
  onAction?: (action: ViewAction, record: ViewRecord) => void | Promise<void>;
  /** Row click in the table / timeline (client navigation). Falls back to the link. */
  onOpen?: (record: ViewRecord) => void;
}

/** Bound server action for persisted inline toggles in detail blocks (checklist checked_key). */
export type PatchFieldFn = (
  fieldRef: string,
  value: unknown,
) => Promise<{ ok: true } | { ok: false; error: { message: string } }>;

export interface DetailActions {
  patchField?: PatchFieldFn;
  /** Bound "Refresh preview" server action (spec 08), offered on active records. */
  refreshPreview?: () => Promise<
    { ok: true; status: "none" | "pending" | "ready" | "failed" } | { ok: false; message: string }
  >;
}

export function defaultDetailHref(record: Pick<ViewRecord, "id">): string {
  return `/records/${encodeURIComponent(record.id)}`;
}
