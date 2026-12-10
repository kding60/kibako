import { projectForCollection } from "@core/domain";
import { defaultPacks } from "@core/packs";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CustomizeViewDrawer } from "@/components/app/customize-view-drawer";
import { EmptyState } from "@/components/app/empty-state";
import { LayoutSwitcher } from "@/components/app/layout-switcher";
import { NewRecordSheet } from "@/components/app/new-record-sheet";
import { PackCollection } from "@/components/app/pack-collection";
import { PageHeader } from "@/components/app/page-header";
import { SearchBox } from "@/components/app/search-box";
import { buttonVariants } from "@/components/ui/button";
import { availableLayouts, pickLayout } from "@/components/views/registry";
import { getServices } from "@/lib/server/container";
import { withTenantBatch } from "@/lib/server/db";
import { photoOptionsFor } from "@/lib/server/photo-usage";
import { loadPackSchema, loadPackView } from "@/lib/server/reads";
import { requireUser } from "@/lib/server/session";
import { getTimeZone } from "@/lib/server/time-zone";
import { resolveFormSections } from "@/lib/view-utils/form-layout";
import { packLead } from "@/lib/view-utils/format";
import { toViewRecord } from "@/lib/view-utils/records";
import { unwrap } from "@/lib/view-utils/result";

export const dynamic = "force-dynamic";

function param(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export async function generateMetadata({ params }: PageProps<"/packs/[pack]">): Promise<Metadata> {
  const { pack } = await params;
  const def = defaultPacks.find((p) => p.type === pack);
  return { title: def?.displayName ?? "Page not found" };
}

export default async function PackPage({ params, searchParams }: PageProps<"/packs/[pack]">) {
  const { pack: packType } = await params;
  const sp = await searchParams;
  const query = param(sp.q)?.trim() || undefined;
  const requestedLayout = param(sp.layout) ?? null;
  const cursor = param(sp.cursor);

  const user = await requireUser();
  const services = getServices(user);
  const packDef = defaultPacks.find((p) => p.type === packType);
  const loaded = await withTenantBatch(user.id, async () => {
    const [schemaR, viewR, timeZone] = await Promise.all([
      loadPackSchema(user, packType),
      loadPackView(user, packType),
      getTimeZone(),
    ]);
    if (!schemaR.ok) return { ok: false, schemaR } as const;
    const schema = schemaR.value;
    const { view, hasOverride, warnings } = unwrap(viewR);
    const layouts = availableLayouts(view.collection);
    const layout = pickLayout(view.collection, requestedLayout);
    // Attention groups ("Follow-ups") must see everyone, not one 100-record page: the sectioned cards
    // layout reads the whole pack (spec 05, 2026-12-07). Search and the other layouts page as before.
    const sectioned = !query && layout === "cards" && !!view.collection.cards && !!view.collection.sections;
    const [listR, photos] = await Promise.all([
      query
        ? services.records
            .search(user.id, { packType, query, limit: 50 })
            .then((r) =>
              r.ok ? { ok: true as const, value: { items: r.value.records, nextCursor: null } } : r,
            )
        : sectioned
          ? services.records
              .listActive(user.id, packType)
              .then((r) =>
                r.ok ? { ok: true as const, value: { items: r.value.items, nextCursor: null } } : r,
              )
          : services.records.list(user.id, { packType, status: "active", limit: 100, cursor }),
      schema.enabled ? photoOptionsFor(user, schema.schema) : Promise.resolve(undefined),
    ]);
    return {
      ok: true,
      schema,
      view,
      hasOverride,
      warnings,
      layouts,
      layout,
      listR,
      photos,
      timeZone,
    } as const;
  });
  if (!loaded.ok) {
    if (loaded.schemaR.error.code === "UNKNOWN_PACK") notFound();
    unwrap(loaded.schemaR);
    return null;
  }
  const { schema, view, hasOverride, warnings, layouts, layout, listR, photos, timeZone } = loaded;
  const { items, nextCursor } = unwrap(listR);
  const baseView = packDef?.view ?? view;
  const basePath = `/packs/${packType}`;
  // Only what the collection reads travels to the browser (a long touchpoint log goes as its dates).
  const records = items.map((item) => ({
    ...toViewRecord(item),
    data: projectForCollection(item.data, view.collection),
  }));
  // A pack with nothing in it has nothing to search, lay out or customize yet.
  const empty = records.length === 0 && !query && !cursor;

  return (
    <div>
      <PageHeader
        title={schema.display_name}
        count={query || nextCursor || cursor || records.length === 0 ? undefined : records.length}
        description={
          schema.enabled
            ? packDef
              ? packLead(packDef)
              : undefined
            : "This pack is turned off: your assistant cannot write to it. Turn it on in Settings."
        }
      >
        <NewRecordSheet
          packType={packType}
          packName={schema.display_name}
          noun={view.form?.noun}
          schema={schema.schema}
          sections={resolveFormSections(schema.schema, view.form)}
          hints={packDef?.fieldHints}
          keywordFields={packDef?.keywordFields}
          photos={photos && { ...photos, titleField: packDef?.titleField }}
        />
      </PageHeader>

      {empty ? null : (
        <div className="mb-6 flex flex-wrap items-center gap-2">
          <SearchBox
            action={basePath}
            query={query}
            layout={requestedLayout ?? undefined}
            placeholder={`Search ${schema.display_name.toLowerCase()}`}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 max-sm:w-full sm:ml-auto">
            <LayoutSwitcher basePath={basePath} layouts={layouts} current={layout} query={query} />
            <CustomizeViewDrawer
              packType={packType}
              view={view}
              baseView={baseView}
              hasOverride={hasOverride}
            />
          </div>
        </div>
      )}

      {warnings.length > 0 ? (
        <p role="status" className="mb-4 text-pending-foreground">
          Your saved view no longer matches this pack, so the default view is shown. Open “Customize view” to
          save a new one.
        </p>
      ) : null}

      {query && records.length > 0 ? (
        <p className="mb-5 text-muted-foreground">
          {records.length} {records.length === 1 ? "match" : "matches"} for “{query}”.{" "}
          <Link href={`${basePath}?layout=${layout}`} className="link hover:text-foreground">
            Clear search
          </Link>
        </p>
      ) : null}

      {query && records.length === 0 ? (
        <EmptyState
          title={`No matches for “${query}”`}
          action={
            <Link
              href={`${basePath}?layout=${layout}`}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Clear search
            </Link>
          }
        >
          Search looks through the text of every record in this pack. Try a shorter word, or check the
          spelling.
        </EmptyState>
      ) : null}

      {empty ? (
        <EmptyState title={`No ${schema.display_name.toLowerCase()} yet`}>
          Nothing in this box so far. Ask your assistant to remember something, or write the first card
          yourself with “New”.
        </EmptyState>
      ) : records.length === 0 ? null : (
        <PackCollection
          records={records}
          config={view.collection}
          layout={layout}
          pack={{ type: packType, displayName: schema.display_name }}
          preserveOrder={query !== undefined}
          now={new Date().toISOString()}
          timeZone={timeZone}
        />
      )}

      {nextCursor ? (
        <div className="mt-6 flex justify-center">
          <Link
            href={`${basePath}?${new URLSearchParams({ layout, cursor: nextCursor }).toString()}`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Next page
          </Link>
        </div>
      ) : null}
    </div>
  );
}
