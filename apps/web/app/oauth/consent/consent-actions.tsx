"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { authClient, followAuthRedirect } from "../../(auth)/_lib/auth-client";

/** Approve / Deny for an OAuth authorization in progress (the signed query is sent by the client plugin). */
export function ConsentActions() {
  const [pending, setPending] = useState<"approve" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(accept: boolean) {
    setError(null);
    setPending(accept ? "approve" : "deny");
    try {
      const result = await authClient.oauth2.consent({ accept });
      if (result.error || !followAuthRedirect(result.data)) {
        setError(result.error?.message ?? "This authorization request expired. Start the connection again.");
        setPending(null);
      }
    } catch {
      setError("Could not reach the server. Try again.");
      setPending(null);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="flex-1"
          disabled={pending !== null}
          onClick={() => decide(false)}
        >
          {pending === "deny" ? "Denying…" : "Deny"}
        </Button>
        <Button
          type="button"
          size="lg"
          className="flex-1"
          disabled={pending !== null}
          onClick={() => decide(true)}
        >
          {pending === "approve" ? "Approving…" : "Approve"}
        </Button>
      </div>
    </div>
  );
}
