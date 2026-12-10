import type { DemoEntryError, Result } from "@core/domain";

/**
 * `GET /demo` (spec 09 §2): signs the visitor in to the demo account with a read-only session and
 * sends them home. A factory so tests run it without Next or a database.
 */
export interface DemoEntryDeps {
  enabled: () => boolean;
  enter: (input: { ip: string | null }) => Promise<Result<unknown, DemoEntryError>>;
  /** The visitor's rate-limit key (`client-key.ts`): a keyed hash of their network, or null. */
  clientKey: (headers: Headers) => string | null;
}

/** Search engines: the demo is a door, not content (spec 09 D12). */
export const DEMO_RESPONSE_HEADERS = {
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
} as const;

export const DEMO_UNAVAILABLE_PATH = "/demo/unavailable";

function redirectTo(request: Request, path: string): Response {
  return new Response(null, {
    status: 303,
    headers: { ...DEMO_RESPONSE_HEADERS, Location: new URL(path, request.url).toString() },
  });
}

export function createDemoEntryHandler(deps: DemoEntryDeps) {
  return async function enterDemo(request: Request): Promise<Response> {
    if (!deps.enabled()) {
      return new Response("Not found", { status: 404, headers: DEMO_RESPONSE_HEADERS });
    }
    const result = await deps.enter({ ip: deps.clientKey(request.headers) });
    if (result.ok) return redirectTo(request, "/");
    switch (result.error.code) {
      case "RATE_LIMITED": {
        const minutes = Math.max(1, Math.ceil(result.error.retryAfterSeconds / 60));
        return redirectTo(request, `${DEMO_UNAVAILABLE_PATH}?reason=busy&minutes=${minutes}`);
      }
      case "DEMO_ACCOUNT_MISSING":
        return redirectTo(request, `${DEMO_UNAVAILABLE_PATH}?reason=missing`);
      case "DEMO_DISABLED":
        return new Response("Not found", { status: 404, headers: DEMO_RESPONSE_HEADERS });
    }
  };
}
