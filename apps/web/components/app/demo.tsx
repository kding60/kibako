"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { RUN_YOUR_OWN_PATH } from "@/lib/links";

/**
 * The public demo on the client (spec 09 D10). The server refuses every write for a demo session
 * whatever the client does; this only keeps the page honest: write controls stay visible, and
 * activating one opens one small dialog instead of a dead button or a raw error.
 *
 * Mounted in the app layout for every session, so a refusal that reaches the server anyway (a tab
 * opened before the session became a demo one) opens the same dialog through `refused()`.
 */
export interface DemoControls {
  /** The session is a read-only demo session. */
  readOnly: boolean;
  /** Open the demo dialog. */
  prompt: () => void;
  /** `fn`, or the dialog in a demo session. For click and change handlers of write controls. */
  guard: <A extends unknown[]>(fn: (...args: A) => unknown) => (...args: A) => void;
  /** For a link to a write page (Edit, Add a touchpoint): stops the navigation in a demo session. */
  guardLink: (event: { preventDefault: () => void }) => void;
  /** True (and the dialog opens) when an action's error is the server's READ_ONLY_DEMO refusal. */
  refused: (error: unknown) => boolean;
}

/** An action error carrying the server's READ_ONLY_DEMO code. */
export function isReadOnlyRefusal(error: unknown): boolean {
  return (
    typeof error === "object" && error !== null && (error as { code?: unknown }).code === "READ_ONLY_DEMO"
  );
}

const passthrough: DemoControls = {
  readOnly: false,
  prompt: () => undefined,
  guard:
    (fn) =>
    (...args) =>
      void fn(...args),
  guardLink: () => undefined,
  refused: () => false,
};

const DemoContext = createContext<DemoControls>(passthrough);

export function useDemo(): DemoControls {
  return useContext(DemoContext);
}

export const DEMO_DIALOG_TITLE = "This is a demo. Run your own Kibako to keep notes.";

export function DemoProvider({ readOnly, children }: { readOnly: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const prompt = useCallback(() => setOpen(true), []);
  const controls = useMemo<DemoControls>(
    () => ({
      readOnly,
      prompt,
      guard:
        (fn) =>
        (...args) => {
          if (readOnly) prompt();
          else void fn(...args);
        },
      guardLink: (event) => {
        if (!readOnly) return;
        event.preventDefault();
        prompt();
      },
      refused: (error) => {
        if (!isReadOnlyRefusal(error)) return false;
        prompt();
        return true;
      },
    }),
    [readOnly, prompt],
  );
  return (
    <DemoContext.Provider value={controls}>
      {children}
      <DemoDialog open={open} onOpenChange={setOpen} />
    </DemoContext.Provider>
  );
}

/** "This is a demo. Run your own Kibako to keep notes." · Keep looking · Run your own. */
export function DemoDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="sm:max-w-[26rem]">
        <DialogHeader>
          <DialogTitle className="text-balance">{DEMO_DIALOG_TITLE}</DialogTitle>
          <DialogDescription>
            Look around as much as you like. Nothing you change here is saved, so nobody else&apos;s view of
            the demo changes either.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Keep looking
          </Button>
          <a href={RUN_YOUR_OWN_PATH} className={buttonVariants()} onClick={() => onOpenChange(false)}>
            Run your own
          </a>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
