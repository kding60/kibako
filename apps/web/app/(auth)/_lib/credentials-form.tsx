"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { authClient, followAuthRedirect } from "./auth-client";

type Mode = "sign-in" | "sign-up";

interface AuthResult {
  data: unknown;
  error: { message?: string | undefined; status: number } | null;
}

function field(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

/** A server message as a sentence ("User already exists" → "User already exists."). */
function sentence(message: string | undefined): string | undefined {
  const text = message?.trim();
  return text ? (/[.!?…]$/.test(text) ? text : `${text}.`) : undefined;
}

/** Email/password form (+ optional GitHub). Resumes a pending MCP authorization when there is one. */
export function CredentialsForm({ mode, githubEnabled }: { mode: Mode; githubEnabled: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function finish(result: AuthResult) {
    if (result.error) {
      setError(
        result.error.status === 401
          ? "That email and password don’t match. Check them and try again."
          : (sentence(result.error.message) ?? "Something went wrong. Try again in a moment."),
      );
      setPending(false);
      return;
    }
    if (!followAuthRedirect(result.data)) window.location.assign("/");
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    const form = new FormData(event.currentTarget);
    const email = field(form, "email").trim();
    const password = field(form, "password");
    try {
      await finish(
        mode === "sign-in"
          ? await authClient.signIn.email({ email, password })
          : await authClient.signUp.email({ name: field(form, "name").trim(), email, password }),
      );
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
      setPending(false);
    }
  }

  async function onGitHub() {
    setError(null);
    setPending(true);
    try {
      await finish(await authClient.signIn.social({ provider: "github", callbackURL: "/" }));
    } catch {
      setError("Could not start GitHub sign-in.");
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <form
        onSubmit={onSubmit}
        className="flex flex-col gap-5"
        aria-describedby={error ? "auth-error" : undefined}
      >
        {mode === "sign-up" ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="name" className="font-semibold text-sm">
              Name
            </label>
            <Input className="min-h-11" id="name" name="name" autoComplete="name" required maxLength={100} />
          </div>
        ) : null}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="email" className="font-semibold text-sm">
            Email
          </label>
          <Input
            className="min-h-11"
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            spellCheck={false}
            required
            maxLength={254}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="password" className="font-semibold text-sm">
            Password
          </label>
          <Input
            className="min-h-11"
            id="password"
            name="password"
            type="password"
            autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
            required
            minLength={8}
            maxLength={128}
          />
          {mode === "sign-up" ? (
            <p className="text-muted-foreground text-xs">At least 8 characters.</p>
          ) : null}
        </div>
        {error ? (
          <p id="auth-error" role="alert" className="font-medium text-destructive text-sm">
            {error}
          </p>
        ) : null}
        <Button type="submit" size="lg" disabled={pending} className="mt-1 w-full">
          {pending ? "Please wait…" : mode === "sign-in" ? "Sign in" : "Create account"}
        </Button>
      </form>
      {githubEnabled ? (
        <>
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <Separator className="flex-1" />
            or
            <Separator className="flex-1" />
          </div>
          <Button
            type="button"
            size="lg"
            variant="outline"
            disabled={pending}
            onClick={onGitHub}
            className="w-full"
          >
            Continue with GitHub
          </Button>
        </>
      ) : null}
    </div>
  );
}
