import type { Metadata } from "next";
import Link from "next/link";
import { BrandMark } from "@/components/app/brand-mark";
import { SpotIllustration } from "@/components/app/spot-illustration";
import { buttonVariants } from "@/components/ui/button";

export const metadata: Metadata = { title: "Page not found" };

/** Unknown URL outside the dashboard shell. */
export default function NotFound() {
  return (
    <main className="flex min-h-svh flex-1 flex-col px-6 py-8 sm:px-12 sm:py-10">
      <BrandMark className="self-start text-primary" />
      <div className="my-auto max-w-xl py-16">
        <SpotIllustration variant="missing" className="mb-5 -ml-2" />
        <h1 className="t-page">This page isn’t here</h1>
        <p className="mt-4 text-base text-muted-foreground">
          The link may be out of date or mistyped. Your records are where you left them.
        </p>
        <div className="mt-7">
          <Link href="/" className={buttonVariants({ size: "sm" })}>
            Go home
          </Link>
        </div>
      </div>
    </main>
  );
}
