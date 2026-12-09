// Link-preview limits (spec 08 §9). One place for every number the service, adapter and UI share.

export const PREVIEW_TEXT_LIMITS = Object.freeze({ title: 300, siteName: 100, description: 500, url: 2048 });

/** HTML body cap. Images use MAX_UPLOAD_BYTES (spec 07). */
export const MAX_PREVIEW_HTML_BYTES = 1024 * 1024;

/** Overall deadline of one page or image fetch, every hop and the body included. */
export const PREVIEW_FETCH_TIMEOUT_MS = 5000;

export const MAX_PREVIEW_REDIRECTS = 3;

export interface LinkPreviewLimits {
  /** Page fetches per user per minute (counted on `link_previews.attempted_at`). */
  fetchesPerMinute: number;
  /** A manual refresh of one link waits this long after its last attempt. */
  refreshCooldownSeconds: number;
  /** A `pending` row older than this is treated as failed (and retried by the next save). */
  pendingStaleSeconds: number;
  /** Rows for a record's other URLs are deleted this long after their last attempt. */
  keepOtherUrlsDays: number;
}

export const DEFAULT_LINK_PREVIEW_LIMITS: Readonly<LinkPreviewLimits> = Object.freeze({
  fetchesPerMinute: 20,
  refreshCooldownSeconds: 30,
  pendingStaleSeconds: 60,
  keepOtherUrlsDays: 30,
});
