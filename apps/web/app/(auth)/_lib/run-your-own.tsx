import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { RUN_YOUR_OWN_PATH } from "@/lib/links";
import { AuthShell } from "./auth-shell";

/**
 * "Run your own Kibako to connect an assistant": what an assistant's sign-in leads to on the demo
 * (a read-only demo session at consent, or anyone at sign-in on a showcase, which has no accounts).
 * Nothing derived from the authorization request is shown.
 */
export function RunYourOwnToConnect({ description }: { description: string }) {
  return (
    <AuthShell title="Run your own Kibako to connect an assistant" description={description}>
      <div className="flex flex-col gap-5">
        <p className="text-base text-muted-foreground">
          With your own Kibako, your assistant files what you ask it to keep, and you check it there.
        </p>
        <Link href={RUN_YOUR_OWN_PATH} className={buttonVariants({ size: "lg", className: "w-full" })}>
          Run your own
        </Link>
        <Link href="/" className={buttonVariants({ variant: "outline", size: "lg", className: "w-full" })}>
          Back to the demo
        </Link>
      </div>
    </AuthShell>
  );
}
