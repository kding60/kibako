import { BookOpenIcon } from "lucide-react";
import { exitDemoAction } from "@/lib/actions/demo";
import { RUN_YOUR_OWN_PATH } from "@/lib/links";
import { GitHubLink } from "./github-link";

/**
 * The public demo's banner (spec 09 D11): a slim strip of the box's kraft
 * across the top of the paper, on every app page of a demo session. It says what this is and offers
 * the ways forward: run your own (/run-your-own), the source, or leave. All work before
 * hydration (links and a server-action form).
 */
export const DEMO_BANNER_TEXT =
  "You're looking around a demo. Changes aren't saved — run your own Kibako to keep notes.";

export function DemoBanner() {
  return (
    <section
      aria-label="Demo"
      className="border-sidebar-border border-b bg-sidebar text-sidebar-foreground"
      data-demo-banner
    >
      <div className="px-4 sm:px-8 lg:px-12 xl:px-16">
        <div className="mx-auto flex w-full max-w-[70rem] flex-wrap items-center gap-x-6 gap-y-1.5 py-2.5 sm:py-2">
          <p className="flex min-w-0 flex-[1_1_22rem] items-start gap-2.5 text-pretty text-sm">
            <BookOpenIcon aria-hidden className="mt-[0.1875rem] size-4 shrink-0 text-rail-muted" />
            <span>
              <span className="font-semibold">You&apos;re looking around a demo.</span>{" "}
              <span>Changes aren&apos;t saved — run your own Kibako to keep notes.</span>
            </span>
          </p>
          <div className="-ml-2.5 flex items-center gap-1 pl-6.5 sm:ml-0 sm:pl-0">
            <a
              href={RUN_YOUR_OWN_PATH}
              className="inline-flex h-10 items-center rounded-md px-2.5 font-semibold text-sm underline decoration-current/40 underline-offset-4 outline-none transition-colors hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:h-8"
            >
              Run your own
            </a>
            <form action={exitDemoAction}>
              <button
                type="submit"
                className="h-10 rounded-md px-2.5 text-sidebar-foreground/85 text-sm outline-none transition-colors hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:h-8"
              >
                Exit demo
              </button>
            </form>
            <GitHubLink className="size-10 text-sidebar-foreground/85 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground sm:size-8" />
          </div>
        </div>
      </div>
    </section>
  );
}
