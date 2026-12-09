import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getEnv, githubEnabled } from "@/lib/server/env";
import { getSessionUser } from "@/lib/server/session";
import { AuthShell } from "../_lib/auth-shell";
import { CredentialsForm } from "../_lib/credentials-form";
import { isOAuthRedirect, toQueryString } from "../_lib/query";

export const metadata: Metadata = { title: "Create account" };

export default async function SignUpPage({ searchParams }: PageProps<"/sign-up">) {
  const params = await searchParams;
  if (!isOAuthRedirect(params) && (await getSessionUser())) redirect("/");
  return (
    <AuthShell
      title="Create your account"
      description="Your assistant files notes here as records. You browse, edit and undo them."
      footer={
        <span>
          Already have an account?{" "}
          <Link href={`/sign-in${toQueryString(params)}`} className="link font-semibold text-foreground">
            Sign in
          </Link>
        </span>
      }
    >
      <CredentialsForm mode="sign-up" githubEnabled={githubEnabled(getEnv())} />
    </AuthShell>
  );
}
