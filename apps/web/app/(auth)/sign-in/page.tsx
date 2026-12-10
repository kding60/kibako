import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { demoEnabled } from "@/lib/server/demo/service";
import { getEnv, githubEnabled } from "@/lib/server/env";
import { getSessionUser } from "@/lib/server/session";
import { AuthShell } from "../_lib/auth-shell";
import { CredentialsForm } from "../_lib/credentials-form";
import { DemoLink } from "../_lib/demo-link";
import { isOAuthRedirect, toQueryString } from "../_lib/query";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const params = await searchParams;
  const oauth = isOAuthRedirect(params);
  // A demo visitor (read-only session) may sign in to a real account from here.
  const user = await getSessionUser();
  if (!oauth && user && !user.readOnly) redirect("/");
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
          <p>
            No account yet?{" "}
            <Link href={`/sign-up${toQueryString(params)}`} className="link font-semibold text-foreground">
              Create one
            </Link>
          </p>
          {!oauth && demoEnabled() ? <DemoLink /> : null}
        </div>
      }
    >
      <CredentialsForm mode="sign-in" githubEnabled={githubEnabled(getEnv())} />
    </AuthShell>
  );
}
