"use client";

import { KeyRoundIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { authClient } from "@/app/(auth)/_lib/auth-client";
import { Button } from "@/components/ui/button";
import { useConfirm } from "./confirm-dialog";
import { useDemo } from "./demo";

export interface PasskeyRow {
  id: string;
  /** "iCloud Keychain", "Google Password Manager", … or null when the authenticator is not known. */
  provider: string | null;
  /** Already formatted for the reader, e.g. "Added 3 March 2027". */
  added: string;
}

/**
 * Passkeys for signing in (Settings → Sign-in): add one on this device, remove one. A passkey can't
 * be phished or reused elsewhere, so it is the easiest strong sign-in for a single owner. The
 * password stays: a passkey is an extra way in, never the only one.
 */
export function PasskeySettings({ passkeys }: { passkeys: PasskeyRow[] }) {
  const router = useRouter();
  const demo = useDemo();
  const [dialog, confirm] = useConfirm();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);

  async function add() {
    setAdding(true);
    try {
      const res = await authClient.passkey.addPasskey();
      if (res?.error) {
        // Closing the browser's own dialog is not an error worth a message.
        const message = res.error.message ?? "";
        if (!/cancel|abort|not allowed/i.test(message)) toast.error("The passkey wasn't added. Try again.");
        return;
      }
      toast.success("Passkey added");
      router.refresh();
    } catch {
      toast.error("This browser can't make a passkey here.");
    } finally {
      setAdding(false);
    }
  }

  async function remove(row: PasskeyRow) {
    const ok = await confirm({
      title: "Remove this passkey?",
      description: "You can still sign in with your password, and you can add a passkey again later.",
      confirmLabel: "Remove passkey",
      destructive: true,
    });
    if (!ok) return;
    setRemoving(row.id);
    try {
      const res = await authClient.passkey.deletePasskey({ id: row.id });
      if (res.error) {
        toast.error("The passkey wasn't removed. Try again.");
        return;
      }
      toast.success("Passkey removed");
      router.refresh();
    } finally {
      setRemoving(null);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {passkeys.length === 0 ? (
        <p className="max-w-[60ch] text-muted-foreground">
          No passkeys yet. Add one to sign in with your fingerprint, face or device PIN instead of typing your
          password.
        </p>
      ) : (
        <ul className="divide-y divide-rule">
          {passkeys.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-6 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <KeyRoundIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <p className="font-semibold">{p.provider ?? "Passkey"}</p>
                  <p className="text-muted-foreground text-sm">{p.added}</p>
                </div>
              </div>
              <Button
                variant="ghost"
                size="sm"
                busy={removing === p.id}
                onClick={demo.guard(() => remove(p))}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div>
        <Button variant="outline" busy={adding} onClick={demo.guard(add)}>
          Add a passkey
        </Button>
      </div>
      {dialog}
    </div>
  );
}
