// "Expected failures → Result": every public method of every service returns Promise<Result<…>>.
// Checked by `tsc` (pnpm typecheck); a method that returns a bare value or throws for an expected
// failure does not compile here. The runtime test only keeps vitest from reporting an empty file.
import { expect, it } from "vitest";
import type { MethodName } from "../src/access/index.ts";
import type { LinkPreviewService, MediaService, Result, Services } from "../src/index.ts";

type NonResult<S> = {
  [K in MethodName<S>]: S[K] extends (...args: never[]) => Promise<Result<unknown, unknown>> ? never : K;
}[MethodName<S>];

type Offenders = { [K in keyof Services]: NonResult<Services[K]> }[keyof Services];

// If this line errors, the named method(s) must return Promise<Result<T>> (see services/result.ts).
const none: [Offenders] extends [never] ? true : Offenders = true;

// Background/maintenance methods that deliberately do not return Result. Adding one is a reviewed edit.
const mediaAllowed: NonResult<MediaService> extends "collectGarbage" | "purgeUser" | "usageOf"
  ? true
  : never = true;
const linkAllowed: NonResult<LinkPreviewService> extends "syncAfterWrite" ? true : never = true;

it("service methods return Result (enforced at type level)", () => {
  expect([none, mediaAllowed, linkAllowed]).toEqual([true, true, true]);
});
