/** Rebuilds a query string from Next `searchParams` (keeps repeated keys; drops non-strings). */
export function toQueryString(params: Record<string, string | string[] | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    for (const v of Array.isArray(value) ? value : [value]) if (typeof v === "string") search.append(key, v);
  }
  const s = search.toString();
  return s === "" ? "" : `?${s}`;
}

/** True when the page was reached from an OAuth authorization in progress (signed query). */
export function isOAuthRedirect(params: Record<string, string | string[] | undefined>): boolean {
  return typeof params.sig === "string" && typeof params.client_id === "string";
}
