// "Expected failures → Result": every public method of every service returns Promise<Result<…>>.
// Checked by `tsc` (pnpm typecheck): a method returning a bare value (or Promise<never>) does not
// compile here, and the error names it. It cannot see a `throw` inside a Result-typed method; that is
// what the per-service tests are for. The runtime test only keeps vitest from reporting an empty file.
import { expect, it } from "vitest";
import type { MethodName } from "../src/access/index.ts";
import type { LinkPreviewService, MediaService, Result, Services } from "../src/index.ts";

type NonResult<S> = {
  [K in MethodName<S>]: S[K] extends (...args: never[]) => infer R
    ? [R] extends [Promise<never>]
      ? K
      : R extends Promise<Result<unknown, unknown>>
        ? never
        : K
    : K;
}[MethodName<S>];

type Offenders = { [K in keyof Services]: NonResult<Services[K]> }[keyof Services];
type Exactly<A, B> = [A] extends [B] ? ([B] extends [A] ? true : A) : A;

// If this line errors, the named method(s) must return Promise<Result<T>> (see services/result.ts).
const none: [Offenders] extends [never] ? true : Offenders = true;

// Background/maintenance methods that deliberately do not return Result. Exact: adding one or
// leaving a stale entry both fail, so the list is a reviewed decision.
const mediaAllowed: Exactly<NonResult<MediaService>, "collectGarbage" | "purgeUser" | "usageOf"> = true;
const linkAllowed: Exactly<NonResult<LinkPreviewService>, "syncAfterWrite"> = true;

it("service methods return Result (enforced at type level)", () => {
  expect([none, mediaAllowed, linkAllowed]).toEqual([true, true, true]);
});
