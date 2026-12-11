import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { buttonVariants } from "@/components/ui/button";
import { RUN_YOUR_OWN_PATH } from "@/lib/links";
import { demoEnabled } from "@/lib/server/demo/service";
import { AuthShell } from "../../(auth)/_lib/auth-shell";

// Where `/demo` sends a visitor it cannot let in (spec 09 §2): too many entries from one address,
// or no demo account on this server. Plain words and the way forward; never an error code.
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "The demo",
  robots: { index: false, follow: false },
};

const query = z.object({
  reason: z.enum(["busy", "missing"]).catch("missing"),
  minutes: z.coerce.number().int().min(1).max(60).catch(10),
});

export default async function DemoUnavailablePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!demoEnabled()) notFound();
  const { reason, minutes } = query.parse(await searchParams);
  const busy = reason === "busy";
  return (
    <AuthShell
      title={busy ? "Give it a few minutes" : "The demo isn't set up yet"}
      description={
        busy
          ? `The demo has been opened many times from your network just now. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`
          : "There is no demo account on this server at the moment."
      }
    >
      <div className="flex flex-col gap-5">
        <p className="text-base text-muted-foreground">
          Or run your own Kibako: a free Vercel account is enough, and it takes about five minutes.
        </p>
        <Link href={RUN_YOUR_OWN_PATH} className={buttonVariants({ size: "lg", className: "w-full" })}>
          Run your own
        </Link>
        <p className="text-muted-foreground text-sm">
          <Link href="/" className="link font-semibold text-foreground">
            Back to the start
          </Link>
        </p>
      </div>
    </AuthShell>
  );
}
