"use client";

import { PlusIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { createRecordAction } from "@/lib/actions/records";
import type { ActionError } from "@/lib/actions/result";
import type { FormSectionModel } from "@/lib/view-utils/form-layout";
import type { SchemaNode } from "@/lib/view-utils/schema-form";
import { useConfirm } from "./confirm-dialog";
import { useDemo } from "./demo";
import { SchemaForm, type SchemaFormProps } from "./schema-form";

/**
 * "New" button + a side sheet with the quick form (forms redesign, 2026-12-07): the pack's essential
 * sections, the others as named disclosures. Closing it with something typed (Esc, the backdrop, ×,
 * Cancel) asks before discarding. DUPLICATE_CANDIDATE offers "Create anyway" (allowDuplicate).
 */
export function NewRecordSheet({
  packType,
  packName,
  noun,
  schema,
  sections,
  hints,
  keywordFields,
  photos,
}: {
  packType: string;
  packName: string;
  /** What one record is called ("person"); without it the sheet says "Add to <pack>". */
  noun?: string;
  schema: SchemaNode;
  sections?: readonly FormSectionModel[];
  hints?: Record<string, string>;
  keywordFields?: readonly string[];
  /** Photo uploads (spec 07), when the pack has a photo field. */
  photos?: SchemaFormProps["photos"];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [lastValues, setLastValues] = useState<Record<string, unknown> | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [pending, startTransition] = useTransition();
  const dirty = useRef(false);
  const onDirtyChange = useCallback((d: boolean) => {
    dirty.current = d;
  }, []);
  const [dialog, confirm] = useConfirm();
  const demo = useDemo();

  const reset = () => {
    setError(null);
    setLastValues(null);
    dirty.current = false;
    setFormKey((k) => k + 1);
  };

  // Every way out of the sheet comes through here. With nothing typed it just closes; otherwise it
  // asks first (asked outside any transition, see DESIGN.md "Confirm dialogs").
  const requestClose = async () => {
    if (pending) return;
    if (dirty.current) {
      const discard = await confirm({
        title: noun ? `Discard this new ${noun}?` : "Discard this new record?",
        description: "What you typed here has not been saved.",
        confirmLabel: "Discard",
        cancelLabel: "Keep editing",
        destructive: true,
      });
      if (!discard) return;
    }
    setOpen(false);
    reset();
  };

  const submit = (values: Record<string, unknown>, allowDuplicate = false) =>
    startTransition(async () => {
      setLastValues(values);
      const res = await createRecordAction({ packType, data: values, allowDuplicate });
      if (!res.ok) {
        if (demo.refused(res.error)) return;
        setError(res.error);
        return;
      }
      dirty.current = false;
      setOpen(false);
      reset();
      toast.success(noun ? `Added this ${noun} to ${packName}.` : `Added to ${packName}.`);
      router.push(`/records/${res.recordId}`);
    });

  const duplicate = error?.code === "DUPLICATE_CANDIDATE" ? error : null;
  const label = noun ? `New ${noun}` : "New";

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        // The demo (spec 09): "New" stays, and explains instead of opening a form nobody can save.
        if (next && demo.readOnly) demo.prompt();
        else if (next) setOpen(true);
        else void requestClose();
      }}
    >
      <SheetTrigger render={<Button size="sm" />}>
        <PlusIcon aria-hidden /> {label}
      </SheetTrigger>
      <SheetContent className="w-full gap-0 overflow-y-auto [--form-surface:var(--popover)] sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>{noun ? `New ${noun}` : `Add to ${packName}`}</SheetTitle>
          <SheetDescription>
            Start with what you know; everything else can wait. Saved straight away, and your assistant finds
            it the next time it searches.
          </SheetDescription>
        </SheetHeader>
        <div className="px-6 pt-6">
          <SchemaForm
            key={formKey}
            schema={schema}
            sections={sections}
            variant="quick"
            headingLevel={3}
            hints={hints}
            keywordFields={keywordFields}
            photos={photos}
            initialValues={{}}
            submitLabel={noun ? `Add ${noun}` : "Create"}
            pending={pending}
            errors={error?.fieldErrors}
            onDirtyChange={onDirtyChange}
            onSubmit={(values) => submit(values)}
            onCancel={() => void requestClose()}
            notice={
              duplicate ? (
                <div
                  role="alert"
                  className="rounded-md border border-pending/40 bg-pending-surface px-3 py-2 text-sm"
                >
                  <p className="font-medium text-pending-foreground">{duplicate.message}</p>
                  <ul className="mt-1 list-disc pl-5">
                    {duplicate.candidates?.map((c) => (
                      <li key={c.id}>
                        <Link href={`/records/${c.id}`} className="link">
                          {c.title}
                        </Link>
                      </li>
                    ))}
                  </ul>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="mt-2"
                    busy={pending || !lastValues}
                    onClick={() => lastValues && submit(lastValues, true)}
                  >
                    Create anyway
                  </Button>
                </div>
              ) : error && !error.fieldErrors?.length ? (
                <p role="alert" className="text-destructive text-sm">
                  {error.message}
                </p>
              ) : null
            }
          />
        </div>
        {/* Inside the sheet's portal, so the prompt stacks over it as a nested dialog. */}
        {dialog}
      </SheetContent>
    </Sheet>
  );
}
