import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { demoEnabled } from "@/lib/server/demo/service";
import { getEnv, githubEnabled } from "@/lib/server/env";
import { getSessionUser } from "@/lib/server/session";
import { getSignUpState, isShowcase } from "@/lib/server/sign-up";
import { AuthShell } from "../_lib/auth-shell";
import { CredentialsForm } from "../_lib/credentials-form";
import { DemoLink } from "../_lib/demo-link";
import { isOAuthRedirect, toQueryString } from "../_lib/query";
import { RunYourOwnToConnect } from "../_lib/run-your-own";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const params = await searchParams;
  const oauth = isOAuthRedirect(params);
  // A showcase has no accounts: back to its landing page, or, for an assistant trying to connect, say
  // where connecting works.
  if (isShowcase()) {
    if (!oauth) redirect("/");
    return (
      <RunYourOwnToConnect description="This is Kibako's demo, so there's no account here to connect to." />
    );
  }
  // A demo visitor (read-only session) may sign in to a real account from here.
  const user = await getSessionUser();
  if (!oauth && user && !user.readOnly) redirect("/");
  const signUp = await getSignUpState();
  // First run of a single-owner Kibako: nobody can sign in yet, so set it up.
  if (signUp === "first-run") redirect(`/sign-up${toQueryString(params)}`);
  return (
    <AuthShell
      title="Sign in"
      description={
        oauth
          ? "Sign in to connect your AI assistant to Kibako."
          : "See what your assistant has filed, and what is waiting on you."
      }
      footer={
        <div className="flex flex-col gap-2">
          {signUp === "open" ? (
            <p>
              No account yet?{" "}
              <Link href={`/sign-up${toQueryString(params)}`} className="link font-semibold text-foreground">
                Create one
              </Link>
            </p>
          ) : null}
          {!oauth && demoEnabled() ? <DemoLink /> : null}
        </div>
      }
    >
      <CredentialsForm mode="sign-in" githubEnabled={githubEnabled(getEnv())} />
    </AuthShell>
  );
}
