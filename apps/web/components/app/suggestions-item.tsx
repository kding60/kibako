"use client";

import { CheckIcon, PencilIcon, XIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { approvePendingAction, rejectPendingAction } from "@/lib/actions/pending";
import type { ActionError } from "@/lib/actions/result";
import type { FormSectionModel } from "@/lib/view-utils/form-layout";
import { type SchemaNode, topLevelMergePatch } from "@/lib/view-utils/schema-form";
import { useDemo } from "./demo";
import { SchemaForm } from "./schema-form";
import { arriveFocused } from "./suggestions-desk";

export interface InboxItemData {
  id: string;
  operation: "create" | "update" | "archive";
  title: string;
  currentData: Record<string, unknown> | null;
  proposedData: Record<string, unknown> | null;
}

/** Approve / Edit & approve / Reject for one pending change. Errors stay inline on the item. */
export function InboxItemActions({
  item,
  schema,
  sections,
  hints,
  keywordFields,
  nextHref,
  children,
}: {
  item: InboxItemData;
  /** Where the desk goes after a decision: the next change waiting, or the empty Inbox. */
  nextHref: string;
  schema: SchemaNode | null;
  /** The pack's form layout (`resolveFormSections`): its sections, without the hidden fields. */
  sections?: readonly FormSectionModel[];
  hints?: Record<string, string>;
  keywordFields?: readonly string[];
  /** The server-rendered diff. */
  children: React.ReactNode;
}) {
  const router = useRouter();
  const demo = useDemo();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [pending, startTransition] = useTransition();
  const canEdit = item.operation !== "archive" && schema !== null && item.proposedData !== null;
  const root = useRef<HTMLDivElement>(null);
  // "Edit & approve" swaps the buttons for a form and back: focus follows, to the form's first field
  // on the way in and to the button that opened it on the way out.
  const editButton = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (editing) root.current?.querySelector<HTMLElement>("input, select, textarea")?.focus();
    else if (wasEditing.current) editButton.current?.focus();
    wasEditing.current = editing;
  }, [editing]);
  // A decided change leaves the queue: move on to the next one, whose heading takes focus.
  const moveOn = () => {
    arriveFocused();
    router.replace(nextHref, { scroll: false });
  };

  const approve = (editedData?: Record<string, unknown>) =>
    startTransition(async () => {
      const res = await approvePendingAction(editedData ? { id: item.id, editedData } : { id: item.id });
      if (!res.ok) {
        if (demo.refused(res.error)) return;
        setError(res.error);
        if (res.error.pendingStatus === "failed") router.refresh();
        return;
      }
      setError(null);
      setEditing(false);
      toast.success(item.operation === "archive" ? `Archived ${item.title}.` : `Approved ${item.title}.`);
      moveOn();
    });

  const reject = () =>
    startTransition(async () => {
      const res = await rejectPendingAction({ id: item.id });
      if (!res.ok) {
        if (demo.refused(res.error)) return;
        setError(res.error);
        return;
      }
      toast.success(`Rejected the change to ${item.title}.`);
      moveOn();
    });

  return (
    <div ref={root} className="flex min-w-0 flex-col gap-5">
      {editing && canEdit && schema && item.proposedData ? (
        <SchemaForm
          schema={schema}
          sections={sections}
          hints={hints}
          keywordFields={keywordFields}
          initialValues={item.proposedData}
          submitLabel="Save and approve"
          pending={pending}
          errors={error?.fieldErrors}
          onCancel={() => {
            setEditing(false);
            setError(null);
          }}
          onSubmit={(values) =>
            approve(item.operation === "create" ? values : topLevelMergePatch(item.currentData ?? {}, values))
          }
        />
      ) : (
        <>
          {children}
          {error ? (
            <div
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm"
            >
              <p className="font-medium text-destructive">{error.message}</p>
              {error.fieldErrors?.length ? (
                <ul className="mt-1 list-disc pl-5 text-destructive/90">
                  {error.fieldErrors.map((e) => (
                    <li key={e.path}>{e.message}</li>
                  ))}
                </ul>
              ) : null}
              {error.pendingStatus === "failed" ? (
                <p className="mt-1 text-muted-foreground">
                  This change can no longer be applied and was set aside.
                </p>
              ) : null}
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button onClick={demo.guard(() => approve())} busy={pending} data-inbox-action="approve">
              <CheckIcon aria-hidden /> {item.operation === "archive" ? "Approve archive" : "Approve"}
            </Button>
            {canEdit ? (
              <Button
                ref={editButton}
                variant="outline"
                onClick={demo.guard(() => setEditing(true))}
                busy={pending}
                data-inbox-action="edit"
              >
                <PencilIcon aria-hidden /> Edit & approve
              </Button>
            ) : null}
            <Button variant="ghost" onClick={demo.guard(reject)} busy={pending} data-inbox-action="reject">
              <XIcon aria-hidden /> Reject
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
