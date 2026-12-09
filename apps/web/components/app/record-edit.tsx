"use client";

import { ChevronLeftIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { updateRecordAction } from "@/lib/actions/records";
import type { FieldError } from "@/lib/actions/result";
import { useMountedRef } from "@/lib/use-mounted";
import type { FormSectionModel } from "@/lib/view-utils/form-layout";
import { type SchemaNode, topLevelMergePatch } from "@/lib/view-utils/schema-form";
import { useConfirm } from "./confirm-dialog";
import { useDemo } from "./demo";
import { SchemaForm, type SchemaFormProps } from "./schema-form";
import { useLeaveGuard } from "./use-leave-guard";

/**
 * Set (to the record id) when the edit page hands back to the record page: the toolbar's Edit link
 * takes focus there, so keyboard users land where they started.
 */
export const RETURN_FOCUS_KEY = "kibako:return-focus";

export function markReturnFocus(recordId: string): void {
  try {
    sessionStorage.setItem(RETURN_FOCUS_KEY, recordId);
  } catch {
    // Storage can be unavailable (private modes); focus then starts at the top of the page.
  }
}

/** True once per hand-back for this record. */
export function takeReturnFocus(recordId: string): boolean {
  try {
    if (sessionStorage.getItem(RETURN_FOCUS_KEY) !== recordId) return false;
    sessionStorage.removeItem(RETURN_FOCUS_KEY);
    return true;
  } catch {
    return false;
  }
}

/**
 * The edit page (`/records/:id/edit`, forms redesign 2026-12-07): the record's fields grouped by the
 * pack's form layout, with an index of the sections on wide screens. `only` narrows it to one section
 * ("?section=touchpoints"). The form diff becomes a top-level merge patch sent as the user actor, so
 * an untouched save sends nothing and adds no revision.
 */
export function EditRecordForm({
  recordId,
  packType,
  title,
  schema,
  hints,
  keywordFields,
  data,
  sections,
  only,
  addRow,
  photos,
}: {
  recordId: string;
  packType: string;
  title: string;
  schema: SchemaNode;
  hints?: Record<string, string>;
  keywordFields?: readonly string[];
  data: Record<string, unknown>;
  sections?: readonly FormSectionModel[];
  /** Section id: edit only that section. */
  only?: string;
  /** JSON Pointer of a list to add a row to on arrival ("/touchpoints"). */
  addRow?: string;
  /** Photo uploads (spec 07), when the pack has a photo field. */
  photos?: SchemaFormProps["photos"];
}) {
  const router = useRouter();
  const [errors, setErrors] = useState<FieldError[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [dirty, setDirty] = useState(false);
  const [dialog, confirm] = useConfirm();
  const demo = useDemo();
  const mounted = useMountedRef();
  const recordHref = `/records/${recordId}`;
  const onlySection = only ? sections?.find((s) => s.id === only) : undefined;

  const askDiscard = useCallback(
    () =>
      confirm({
        title: "Discard your changes?",
        description: `Your edits to ${title} have not been saved.`,
        confirmLabel: "Discard changes",
        cancelLabel: "Keep editing",
        destructive: true,
      }),
    [confirm, title],
  );
  useLeaveGuard(dirty && !pending, askDiscard);

  // The page opens on its heading, so keyboard and screen-reader users start at the top of the form.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  const backToRecord = () => {
    markReturnFocus(recordId);
    router.push(recordHref);
  };

  return (
    <section aria-labelledby="edit-heading">
      <header className="mb-8 border-rule border-b pb-5">
        <Link
          href={recordHref}
          className="-my-1 inline-flex min-h-8 items-center gap-1 rounded-sm text-muted-foreground text-sm outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronLeftIcon aria-hidden className="-ml-1 size-4" />
          {title}
        </Link>
        <h1 ref={heading} tabIndex={-1} id="edit-heading" className="t-page mt-2 outline-none">
          {onlySection ? `${title}: ${onlySection.title.toLowerCase()}` : `Edit ${title}`}
        </h1>
        <p className="t-lead mt-2">
          Saving adds a change to its history, so you can undo it.
          {onlySection ? (
            <>
              {" "}
              <Link href={`${recordHref}/edit`} className="link font-sans text-base not-italic">
                Edit all fields
              </Link>
            </>
          ) : null}
        </p>
      </header>
      {message ? (
        <p role="alert" className="mb-4 text-destructive text-sm">
          {message}
        </p>
      ) : null}
      <div className={onlySection ? "max-w-[52rem]" : "max-w-[66rem]"}>
        <SchemaForm
          schema={schema}
          hints={hints}
          keywordFields={keywordFields}
          initialValues={data}
          sections={sections}
          only={onlySection?.id}
          index
          addRow={addRow}
          photos={photos}
          submitLabel="Save changes"
          pending={pending}
          errors={errors}
          onDirtyChange={setDirty}
          onCancel={async () => {
            if (dirty && !(await askDiscard())) return;
            backToRecord();
          }}
          onSubmit={(values) =>
            startTransition(async () => {
              const patch = topLevelMergePatch(data, values);
              if (Object.keys(patch).length === 0) {
                toast.success("No changes.");
                backToRecord();
                return;
              }
              const res = await updateRecordAction({ packType, id: recordId, patch });
              if (!mounted.current) return; // left the page meanwhile: nothing to update
              if (!res.ok) {
                // Reached by URL in the demo (spec 09): the dialog explains, the form stays as typed.
                if (demo.refused(res.error)) return;
                setErrors(res.error.fieldErrors ?? []);
                setMessage(res.error.fieldErrors?.length ? null : res.error.message);
                return;
              }
              setDirty(false);
              toast.success(
                res.changedFields.length > 0
                  ? `Saved ${res.changedFields.join(", ").replaceAll("_", " ")}.`
                  : "No changes.",
              );
              backToRecord();
            })
          }
        />
      </div>
      {dialog}
    </section>
  );
}
