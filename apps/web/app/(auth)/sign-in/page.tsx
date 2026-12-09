import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getEnv, githubEnabled } from "@/lib/server/env";
import { getSessionUser } from "@/lib/server/session";
import { AuthShell } from "../_lib/auth-shell";
import { CredentialsForm } from "../_lib/credentials-form";
import { isOAuthRedirect, toQueryString } from "../_lib/query";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const params = await searchParams;
  const oauth = isOAuthRedirect(params);
  if (!oauth && (await getSessionUser())) redirect("/");
  return (
    <AuthShell
      title="Sign in"
      description={
        oauth
          ? "Sign in to connect your AI assistant to Kibako."
          : "See what your assistant has filed, and what is waiting on you."
      }
      footer={
        <span>
          No account yet?{" "}
          <Link href={`/sign-up${toQueryString(params)}`} className="link font-semibold text-foreground">
            Create one
          </Link>
        </span>
      }
    >
      <CredentialsForm mode="sign-in" githubEnabled={githubEnabled(getEnv())} />
    </AuthShell>
  );
}
