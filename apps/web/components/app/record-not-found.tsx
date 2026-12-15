import Link from "next/link";
import { SpotIllustration } from "@/components/app/spot-illustration";
import { buttonVariants } from "@/components/ui/button";

/**
 * "Record not found" UI. Rendered directly by the record page for NOT_FOUND (so the text and the
 * Inbox link are in the server-rendered HTML — a nested `notFound()` reaches Next's SSR error
 * shell and would only appear after hydration; spec 05 "Fixes (E2E review)"), and kept as the
 * segment's not-found boundary for any other `notFound()`.
 */
export function RecordNotFoundMessage({ pendingChangeId }: { pendingChangeId?: string | undefined }) {
  const waiting = pendingChangeId !== undefined;
  return (
    <div className="max-w-xl py-10">
      <SpotIllustration variant={waiting ? "connect" : "missing"} className="mb-5 -ml-2" />
      <h1 className="t-page">
        {waiting ? "This record is waiting for your approval" : "This record isn’t here"}
      </h1>
      <p className="mt-4 text-base text-muted-foreground">
        {waiting
          ? "Your assistant suggested it, but it is not saved until you approve it in Suggestions."
          : "If your assistant just suggested it, it is waiting for your approval in Suggestions. Otherwise it may have been removed or the link is wrong."}
      </p>
      <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3">
        <Link
          href={waiting ? `/suggestions?item=${encodeURIComponent(pendingChangeId)}` : "/suggestions"}
          className={buttonVariants({ size: "sm" })}
        >
          Review suggestions
        </Link>
        <Link
          href="/"
          className="link inline-flex min-h-6 items-center text-muted-foreground hover:text-foreground"
        >
          Go home
        </Link>
      </div>
    </div>
  );
}
