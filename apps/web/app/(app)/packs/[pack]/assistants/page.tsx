import { AGENT_CONTEXT_LIMIT } from "@core/domain";
import { defaultPacks } from "@core/packs";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/app/back-link";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { buttonVariants } from "@/components/ui/button";
import { CONTEXT_INSTRUCTIONS_BUDGET, planContextInstructions } from "@/lib/mcp/format";
import { SERVER_INSTRUCTIONS } from "@/lib/mcp/instructions";
import { getServices } from "@/lib/server/container";
import { withTenantBatch } from "@/lib/server/db";
import { loadPackSchema } from "@/lib/server/reads";
import { requireUser } from "@/lib/server/session";
import { unwrap } from "@/lib/view-utils/result";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "What your assistants are told" };

/** The pinned records exactly as the MCP server sends them, and what did not fit. */
export default async function AssistantsPage({ params }: PageProps<"/packs/[pack]/assistants">) {
  const { pack: packType } = await params;
  const pack = defaultPacks.find((p) => p.type === packType);
  if (!pack?.agentContext) notFound();
  const user = await requireUser();
  const [contextR, schemaR] = await withTenantBatch(user.id, () =>
    Promise.all([getServices(user).records.getContext(user.id), loadPackSchema(user, packType)]),
  );
  const context = unwrap(contextR);
  const { enabled } = unwrap(schemaR);
  const { text, included, used } = planContextInstructions(context);
  const leftOut = context.items.slice(included);
  const others = context.searchable.reduce((n, s) => n + s.count, 0);
  const basePath = `/packs/${packType}`;

  return (
    <div>
      <PageHeader
        back={<BackLink href={basePath}>{pack.displayName}</BackLink>}
        title="What your assistants are told"
        description="Sent to every connected assistant at the start of a conversation, word for word."
      />
      {text === null ? (
        <EmptyState
          title={enabled ? "Nothing is pinned yet" : `${pack.displayName} is turned off`}
          action={
            <Link
              href={enabled ? basePath : "/settings"}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              {enabled ? `Go to ${pack.displayName}` : "Go to Settings"}
            </Link>
          }
        >
          {enabled
            ? "Pin a memory with “Always know” and it appears here."
            : "While it is off, your assistants are told none of it."}
        </EmptyState>
      ) : (
        <div className="flex max-w-3xl flex-col gap-10">
          <section aria-labelledby="told">
            <h2 id="told" className="t-section mb-3">
              Told at the start
            </h2>
            <p className="wrap-anywhere whitespace-pre-wrap rounded-md border border-border bg-card px-5 py-4 leading-relaxed">
              {text}
            </p>
            <p className="mt-2.5 text-muted-foreground text-sm">
              Your pinned memories take {used.toLocaleString("en")} of the{" "}
              {CONTEXT_INSTRUCTIONS_BUDGET.toLocaleString("en")} characters there is room for.
            </p>
          </section>

          {leftOut.length > 0 || context.truncated ? (
            <section aria-labelledby="left-out">
              <h2 id="left-out" className="t-section mb-3">
                Did not fit
              </h2>
              {leftOut.length > 0 ? (
                <>
                  <p className="mb-3 text-muted-foreground">
                    An assistant only sees these if it asks Kibako for the rest. Shorten or unpin some to make
                    room.
                  </p>
                  <ul className="divide-y divide-rule border-rule border-y">
                    {leftOut.map((i) => (
                      <li key={i.id} className="py-2.5">
                        <Link href={`/records/${i.id}`} className="hover:underline">
                          {i.title}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
              {context.truncated ? (
                <p className="mt-3 text-muted-foreground">
                  You have pinned more than {AGENT_CONTEXT_LIMIT}. The ones you changed longest ago are left
                  out altogether.
                </p>
              ) : null}
            </section>
          ) : null}

          {others > 0 ? (
            <section aria-labelledby="looked-up">
              <h2 id="looked-up" className="t-section mb-3">
                Looked up when it comes up
              </h2>
              <p>
                {others === 1 ? "1 other memory is" : `${others} other memories are`} not sent. Assistants are
                asked to search for them when the conversation turns to something they may cover.
              </p>
            </section>
          ) : null}

          <section aria-labelledby="standard">
            <h2 id="standard" className="t-section mb-3">
              The standard note
            </h2>
            <p className="mb-3 text-muted-foreground">
              Goes ahead of your memories and is the same for everyone. It tells an assistant how to use
              Kibako.
            </p>
            <p className="text-muted-foreground text-sm leading-relaxed">{SERVER_INSTRUCTIONS}</p>
          </section>

          <p className="text-muted-foreground">
            Some apps do not pass this on. If yours seems not to know you, copy the instruction in{" "}
            <Link href="/settings" className="link hover:text-foreground">
              Settings
            </Link>
            .
          </p>
        </div>
      )}
    </div>
  );
}
