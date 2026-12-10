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

export const metadata: Metadata = { title: "Create account" };

export default async function SignUpPage({ searchParams }: PageProps<"/sign-up">) {
  const params = await searchParams;
  const oauth = isOAuthRedirect(params);
  // A demo visitor (read-only session) may create a real account from here.
  const user = await getSessionUser();
  if (!oauth && user && !user.readOnly) redirect("/");
  return (
    <AuthShell
      title="Create your account"
      description="Your assistant files notes here as records. You browse, edit and undo them."
      footer={
        <div className="flex flex-col gap-2">
          <p>
            Already have an account?{" "}
            <Link href={`/sign-in${toQueryString(params)}`} className="link font-semibold text-foreground">
              Sign in
            </Link>
          </p>
          {!oauth && demoEnabled() ? <DemoLink /> : null}
        </div>
      }
    >
      <CredentialsForm mode="sign-up" githubEnabled={githubEnabled(getEnv())} />
    </AuthShell>
  );
}
