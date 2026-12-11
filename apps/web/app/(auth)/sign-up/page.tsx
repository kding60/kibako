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

export const metadata: Metadata = { title: "Create account" };

export default async function SignUpPage({ searchParams }: PageProps<"/sign-up">) {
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
  // A demo visitor (read-only session) may create a real account from here.
  const user = await getSessionUser();
  if (!oauth && user && !user.readOnly) redirect("/");
  const signUp = await getSignUpState();
  // A single-owner Kibako whose owner exists: there is nothing to create here.
  if (signUp === "closed") redirect(`/sign-in${toQueryString(params)}`);
  const firstRun = signUp === "first-run";
  return (
    <AuthShell
      title={firstRun ? "Set up your Kibako" : "Create your account"}
      description={
        firstRun
          ? "Create the account you'll sign in with. Then sign-up closes, so this Kibako stays yours."
          : "Your assistant files notes here as records. You browse, edit and undo them."
      }
      footer={
        <div className="flex flex-col gap-2">
          {firstRun ? null : (
            <p>
              Already have an account?{" "}
              <Link href={`/sign-in${toQueryString(params)}`} className="link font-semibold text-foreground">
                Sign in
              </Link>
            </p>
          )}
          {!oauth && demoEnabled() ? <DemoLink /> : null}
        </div>
      }
    >
      <CredentialsForm mode="sign-up" githubEnabled={githubEnabled(getEnv())} />
    </AuthShell>
  );
}
