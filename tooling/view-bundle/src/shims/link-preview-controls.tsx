// The vault keeps no fetched previews, so there is nothing to refresh or wait for.
export type RefreshPreviewFn = () => Promise<never>;

export function LinkPreviewControls() {
  return null;
}

export function LinkPreviewPoller() {
  return null;
}
