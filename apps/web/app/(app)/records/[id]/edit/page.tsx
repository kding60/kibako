import { defaultPacks } from "@core/packs";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { cache } from "react";
import { EditRecordForm } from "@/components/app/record-edit";
import { RecordNotFoundMessage } from "@/components/app/record-not-found";
import { getServices } from "@/lib/server/container";
import { withTenantBatch } from "@/lib/server/db";
import { photoOptionsFor } from "@/lib/server/photo-usage";
import { loadPackSchema, loadPackView } from "@/lib/server/reads";
import { requireUser } from "@/lib/server/session";
import { resolveFormSections } from "@/lib/view-utils/form-layout";
import { unwrap } from "@/lib/view-utils/result";

export const dynamic = "force-dynamic";

const loadRecord = cache(async (id: string) => {
  const user = await requireUser();
  return { user, recordR: await getServices(user).records.get(user.id, id) };
});

function param(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export async function generateMetadata({ params }: PageProps<"/records/[id]/edit">): Promise<Metadata> {
  const { recordR } = await loadRecord((await params).id);
  return { title: recordR.ok ? `Edit ${recordR.value.title}` : "Record not found" };
}

/**
 * Edit a record (forms redesign, 2026-12-07). `?section=<id>` edits one section of the pack's form
 * layout; `&add=/<list>` also adds a row to that list ("Add a touchpoint" on the record page).
 */
export default async function EditRecordPage({ params, searchParams }: PageProps<"/records/[id]/edit">) {
  const { id } = await params;
  const sp = await searchParams;
  const { user, recordR } = await loadRecord(id);
  if (!recordR.ok) {
    if (recordR.error.code === "NOT_FOUND") {
      return <RecordNotFoundMessage pendingChangeId={recordR.error.pendingChanges?.[0]?.id} />;
    }
    unwrap(recordR);
    return null;
  }
  const record = recordR.value;
  // An archived record is restored from its page before it can be edited.
  if (record.status !== "active") redirect(`/records/${record.id}`);
  const packDef = defaultPacks.find((p) => p.type === record.packType);
  const { view, schema, photos } = await withTenantBatch(user.id, async () => {
    const [viewR, schemaR] = await Promise.all([
      loadPackView(user, record.packType),
      loadPackSchema(user, record.packType),
    ]);
    const { view } = unwrap(viewR);
    const schema = unwrap(schemaR);
    const photos = await photoOptionsFor(user, schema.schema);
    return { view, schema, photos };
  });
  const sections = resolveFormSections(schema.schema, view.form);
  const section = param(sp.section);
  const only = sections.some((s) => s.id === section) ? section : undefined;
  // Only a list pointer ("/touchpoints") inside the section being edited.
  const add = param(sp.add);
  const addRow =
    add &&
    /^\/[a-z_][a-z0-9_]*$/.test(add) &&
    (!only || sections.find((s) => s.id === only)?.fields.includes(add.slice(1)))
      ? add
      : undefined;

  return (
    <EditRecordForm
      // A new section or shortcut is a new form (fresh state, focus on the heading again).
      key={`${only ?? ""}${addRow ?? ""}`}
      recordId={record.id}
      packType={record.packType}
      title={record.title}
      schema={schema.schema}
      hints={packDef?.fieldHints}
      keywordFields={packDef?.keywordFields}
      data={record.data}
      sections={sections}
      only={only}
      addRow={addRow}
      photos={photos && { ...photos, titleField: packDef?.titleField }}
    />
  );
}
