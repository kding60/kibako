import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Button, buttonVariants } from "@/components/ui/button";
import { signUpFromDemoAction } from "@/lib/actions/demo";
import { getAuth } from "@/lib/server/auth";
import { consentClientName, redirectTarget, verifyConsentQuery } from "@/lib/server/consent";
import { getEnv } from "@/lib/server/env";
import { getSessionUser } from "@/lib/server/session";
import { AuthShell } from "../../(auth)/_lib/auth-shell";
import { isOAuthRedirect, toQueryString } from "../../(auth)/_lib/query";
import { ConsentActions } from "./consent-actions";

export const metadata: Metadata = { title: "Authorize access" };

const SCOPE_LABELS: Record<string, string> = {
  openid: "Confirm who you are",
  profile: "See your name and profile picture",
  email: "See your email address",
  offline_access: "Stay connected without asking you to sign in again",
};

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

async function clientName(clientId: string): Promise<string | null> {
  try {
    const client = await getAuth().api.getOAuthClientPublic({
      query: { client_id: clientId },
      headers: await headers(),
    });
    return consentClientName(client.client_name);
  } catch {
    return null;
  }
}

/**
 * A demo visitor (spec 09 D6): the demo cannot be connected, and nothing derived from the query is
 * shown. Better Auth refuses the consent itself; this page only says so in words.
 */
function DemoConsent() {
  return (
    <AuthShell
      title="Sign up to connect an assistant"
      description="The demo is read-only, so an AI assistant can't be connected to it."
    >
      <div className="flex flex-col gap-5">
        <p className="text-base text-muted-foreground">
          With your own Kibako, your assistant files what you ask it to keep, and you check it here.
        </p>
        <form action={signUpFromDemoAction}>
          <Button type="submit" size="lg" className="w-full">
            Sign up
          </Button>
        </form>
        <Link href="/" className={buttonVariants({ variant: "outline", size: "lg", className: "w-full" })}>
          Back to the demo
        </Link>
      </div>
    </AuthShell>
  );
}

export default async function ConsentPage({ searchParams }: PageProps<"/oauth/consent">) {
  const params = await searchParams;
  const viewer = await getSessionUser();
  if (viewer?.readOnly) return <DemoConsent />;
  if (!isOAuthRedirect(params)) {
    return (
      <AuthShell
        title="Nothing to authorize"
        description="This page is opened by an AI assistant asking for access."
      >
        <p className="text-sm text-muted-foreground">Start the connection from your MCP client again.</p>
      </AuthShell>
    );
  }
  // Never render anything derived from a query Better Auth did not sign (or that expired).
  if (!(await verifyConsentQuery(params, getEnv().BETTER_AUTH_SECRET))) {
    return (
      <AuthShell title="This authorization link is invalid" description="It was altered or has expired.">
        <p role="alert" className="text-sm text-muted-foreground">
          Nothing was shared. Start the connection from your MCP client again.
        </p>
      </AuthShell>
    );
  }
  const user = viewer;
  if (!user) redirect(`/sign-in${toQueryString(params)}`);

  const clientId = first(params.client_id) ?? "";
  const name = await clientName(clientId);
  const scopes = (first(params.scope) ?? "").split(" ").filter(Boolean);
  const target = redirectTarget(first(params.redirect_uri));

  return (
    <AuthShell
      title="Allow an unverified app to access your Kibako?"
      description={
        <>
          Signed in as <span className="font-medium text-foreground">{user.email}</span>
        </>
      }
    >
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-1.5 rounded-md border border-pending/35 bg-pending-surface p-4">
          <p className="font-semibold text-pending-foreground text-xs">Access will be sent to</p>
          <p className="break-all font-mono text-base font-semibold text-foreground">
            {target ? target.origin : "an unknown address"}
          </p>
          <p className="text-xs text-muted-foreground">
            The app calls itself <span className="text-foreground">“{name ?? "unnamed"}”</span>. Anyone can
            register an app with any name — this name is not verified. Only approve if you just started
            connecting an app that sends you back to this address.
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <p className="font-semibold">If you approve, it will be able to:</p>
          <ul className="flex list-disc flex-col gap-1.5 pl-5 text-muted-foreground">
            <li>Read and search your records</li>
            <li>
              Create and update records (changes that overwrite or delete data wait in your Pending Inbox)
            </li>
            {scopes.map((scope) => (
              <li key={scope}>
                {SCOPE_LABELS[scope] ?? "Use the permission"} <code className="text-xs">{scope}</code>
              </li>
            ))}
          </ul>
        </div>
        <ConsentActions />
      </div>
    </AuthShell>
  );
}
