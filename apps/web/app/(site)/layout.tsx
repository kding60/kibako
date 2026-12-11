import Link from "next/link";
import { redirect } from "next/navigation";
import { BrandMark } from "@/components/app/brand-mark";
import { GitHubLink } from "@/components/app/github-link";
import { buttonVariants } from "@/components/ui/button";
import { HOSTED_INTEREST_URL, REPO_URL } from "@/lib/links";
import { demoEnabled } from "@/lib/server/demo/service";
import { isShowcase } from "@/lib/server/sign-up";
import { External } from "./_lib/external";

/**
 * The public pages of a server with the demo on: the landing page and "Run your own". On anyone's own
 * Kibako (demo off) they do not exist and the visitor goes to sign-in.
 */
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  if (!demoEnabled()) redirect("/sign-in");
  return (
    <div className="flex min-h-svh flex-col">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-card px-3 py-2 text-sm shadow-(--shadow-card-hover) focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus-visible:ring-2 focus-visible:ring-ring"
      >
        Skip to content
      </a>
      <header className="px-5 sm:px-8 lg:px-12">
        <div className="mx-auto flex h-16 w-full max-w-[70rem] items-center justify-between gap-4">
          <BrandMark className="text-primary" />
          <nav aria-label="Site" className="flex items-center gap-1">
            {/* A showcase has no accounts to sign in to; a hosted server running a demo does. */}
            {isShowcase() ? null : (
              <Link href="/sign-in" className={buttonVariants({ variant: "ghost", size: "sm" })}>
                Sign in
              </Link>
            )}
            <GitHubLink />
          </nav>
        </div>
      </header>

      <main id="main" tabIndex={-1} className="flex-1 px-5 pb-20 outline-none sm:px-8 lg:px-12">
        <div className="mx-auto w-full max-w-[70rem]">{children}</div>
      </main>

      <footer className="border-rule border-t px-5 sm:px-8 lg:px-12">
        <div className="mx-auto flex w-full max-w-[70rem] flex-wrap items-center justify-between gap-x-8 gap-y-3 py-6 text-muted-foreground text-sm">
          <p>
            Rather not run it yourself? There&apos;s no hosted Kibako yet.{" "}
            <External href={HOSTED_INTEREST_URL} className="link text-foreground">
              Say you&apos;d use one
            </External>
          </p>
          <p>
            Self-hosted.{" "}
            <External href={REPO_URL} className="link text-foreground">
              Source on GitHub
            </External>
          </p>
        </div>
      </footer>
    </div>
  );
}
