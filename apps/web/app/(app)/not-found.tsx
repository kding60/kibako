import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

/** Unknown page inside the dashboard (e.g. a pack that does not exist): stays in the shell. */
export default function DashboardNotFound() {
  return (
    <div className="max-w-xl py-10">
      <h1 className="t-page">This page isn’t here</h1>
      <p className="mt-4 text-base text-muted-foreground">
        The link may be out of date, or the pack was renamed. Your records are where you left them.
      </p>
      <div className="mt-7">
        <Link href="/" className={buttonVariants({ size: "sm" })}>
          Go home
        </Link>
      </div>
    </div>
  );
}
