"use client";

import { Link2Icon, PlusIcon, SearchIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { revertRevisionAction } from "@/lib/actions/history";
import { findLinkCandidatesAction, type LinkCandidate } from "@/lib/actions/records";
import type { ActionResult } from "@/lib/actions/result";
import { cn } from "@/lib/utils";
import { useDemo } from "./demo";
import { PackIcon } from "./pack-icon";

/** A connected record, either direction. Links are one-way in data; people read them as one list. */
export interface Connection {
  id: string;
  packType: string;
  title: string;
  status: "active" | "archived";
  note: string | null;
  /** `out`: this record's own link (it can be unlinked here); `in`: another record links here. */
  direction: "out" | "in";
}

export interface ConnectionPack {
  displayName: string;
  icon: string;
}

type StoredLink = { record_id: string; note?: string };

/**
 * "Connected" on the record page (2026-12-11): the records this one links to and the records linking
 * here, as one ruled list. Its own links can be unlinked (undoable); "Link a record" searches every
 * pack. `patchField` is absent for an archived record (read only).
 */
export function RecordConnections({
  recordId,
  stored,
  connections,
  truncated,
  packs,
  patchField,
}: {
  recordId: string;
  /** `data.related` as stored: the list every change is made to, notes kept. */
  stored: StoredLink[];
  connections: Connection[];
  /** More records link here than are shown. */
  truncated: boolean;
  packs: Record<string, ConnectionPack>;
  patchField?: (fieldRef: string, value: unknown) => Promise<ActionResult<{ revisionId: string | null }>>;
}) {
  const router = useRouter();
  const demo = useDemo();
  const [pending, startTransition] = useTransition();
  // The record being linked or unlinked: only its row shows the wait.
  const [working, setWorking] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const addRef = useRef<HTMLButtonElement>(null);
  const headingId = useId();
  const linked = new Set(connections.filter((c) => c.direction === "out").map((c) => c.id));

  const save = (targetId: string, next: StoredLink[], done: (revisionId: string | null) => void) => {
    if (!patchField || pending) return;
    setWorking(targetId);
    startTransition(async () => {
      const res = await patchField("data.related", next.length > 0 ? next : null);
      if (!res.ok) {
        if (!demo.refused(res.error)) toast.error(res.error.message);
        return;
      }
      done(res.revisionId);
      router.refresh();
    });
  };

  const undo = (revisionId: string | null) =>
    revisionId
      ? {
          label: "Undo",
          onClick: async () => {
            const res = await revertRevisionAction({ recordId, revisionId });
            if (res.ok) router.refresh();
            else if (!demo.refused(res.error)) toast.error(res.error.message);
          },
        }
      : undefined;

  const unlink = (c: Connection) =>
    save(
      c.id,
      stored.filter((l) => l.record_id !== c.id),
      (revisionId) => {
        toast.success(`Unlinked ${c.title}.`, { action: undo(revisionId) });
        addRef.current?.focus();
      },
    );

  const link = (candidate: LinkCandidate) =>
    save(candidate.id, [...stored, { record_id: candidate.id }], (revisionId) => {
      setOpen(false);
      toast.success(`Linked ${candidate.title}.`, { action: undo(revisionId) });
    });

  return (
    <section aria-labelledby={headingId} className="mt-12">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 id={headingId} className="t-section">
          Connected
        </h2>
        {patchField ? (
          <Button ref={addRef} variant="outline" size="sm" onClick={demo.guard(() => setOpen(true))}>
            <PlusIcon aria-hidden /> Link a record
          </Button>
        ) : null}
      </div>
      {connections.length === 0 ? (
        <p className="text-muted-foreground">
          Nothing is linked yet. Link the people, recipes or articles this one belongs with.
        </p>
      ) : (
        <ul className="divide-y divide-rule border-rule border-y">
          {connections.map((c) => (
            <ConnectionRow
              key={`${c.direction}-${c.id}`}
              connection={c}
              pack={packs[c.packType]}
              onUnlink={patchField && c.direction === "out" ? () => unlink(c) : undefined}
              busy={pending && working === c.id}
            />
          ))}
        </ul>
      )}
      {truncated ? (
        <p className="mt-2 text-muted-foreground text-xs">Showing the most recent records that link here.</p>
      ) : null}
      {patchField ? (
        <LinkPicker
          open={open}
          onOpenChange={setOpen}
          recordId={recordId}
          linked={linked}
          packs={packs}
          linking={pending ? working : null}
          onPick={demo.guard(link)}
        />
      ) : null}
    </section>
  );
}

function ConnectionRow({
  connection: c,
  pack,
  onUnlink,
  busy,
}: {
  connection: Connection;
  pack: ConnectionPack | undefined;
  onUnlink?: () => void;
  busy: boolean;
}) {
  const archived = c.status === "archived";
  return (
    <li className="flex items-start gap-3 py-3">
      <PackIcon name={pack?.icon ?? ""} className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <p className="leading-snug">
          <Link
            href={`/records/${c.id}`}
            className={cn(
              "rounded-sm font-semibold outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring",
              archived && "font-normal text-muted-foreground",
            )}
          >
            {c.title}
          </Link>{" "}
          <span className="text-muted-foreground text-sm">
            · {pack?.displayName ?? c.packType}
            {archived ? " · archived" : ""}
          </span>
        </p>
        {c.note ? (
          <p className="mt-0.5 text-muted-foreground text-sm first-letter:uppercase">{c.note}</p>
        ) : null}
      </div>
      {onUnlink ? (
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={`Unlink ${c.title}`}
          title="Unlink"
          onClick={onUnlink}
          busy={busy}
          className="shrink-0"
        >
          <XIcon aria-hidden />
        </Button>
      ) : null}
    </li>
  );
}

function LinkPicker({
  open,
  onOpenChange,
  recordId,
  linked,
  packs,
  linking,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  recordId: string;
  linked: ReadonlySet<string>;
  packs: Record<string, ConnectionPack>;
  /** The record being linked right now, if any. */
  linking: string | null;
  onPick: (candidate: LinkCandidate) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<LinkCandidate[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const searchId = useId();
  const seq = useRef(0);

  useEffect(() => {
    if (!open) return;
    const mine = ++seq.current;
    // Short pause while typing; an empty box lists the most recent records.
    const timer = setTimeout(async () => {
      const res = await findLinkCandidatesAction({ query, excludeId: recordId });
      if (mine !== seq.current) return; // a newer search is on its way
      if (res.ok) {
        setResults(res.records);
        setError(null);
      } else setError(res.error.message);
    }, 200);
    return () => clearTimeout(timer);
  }, [open, query, recordId]);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) {
          setQuery("");
          setResults(null);
        }
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Link a record</DialogTitle>
          <DialogDescription>
            Find the person, recipe, article or entry this one belongs with.
          </DialogDescription>
        </DialogHeader>
        <div className="relative">
          <label htmlFor={searchId} className="sr-only">
            Search your records
          </label>
          <SearchIcon
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            id={searchId}
            type="search"
            autoFocus
            autoComplete="off"
            placeholder="Search by name or title"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="pl-9"
          />
        </div>
        <div aria-live="polite" className="min-h-24">
          {error ? (
            <p className="text-destructive">{error}</p>
          ) : results === null ? (
            <p className="text-muted-foreground">Looking…</p>
          ) : results.length === 0 ? (
            <p className="text-muted-foreground">
              {query.trim()
                ? `Nothing matches “${query.trim()}”. Try another word.`
                : "There is nothing to link yet."}
            </p>
          ) : (
            <ul className="divide-y divide-rule">
              {results.map((r) => {
                const already = linked.has(r.id);
                const pack = packs[r.packType];
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      disabled={already}
                      aria-busy={linking === r.id || undefined}
                      onClick={() => {
                        if (linking === null) onPick(r);
                      }}
                      className="flex w-full items-center gap-3 rounded-md px-2 py-2.5 text-left outline-none transition-colors hover:bg-foreground/6 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-60 disabled:hover:bg-transparent"
                    >
                      <PackIcon name={pack?.icon ?? ""} className="size-4 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate font-medium">{r.title}</span>
                      <span className="shrink-0 text-muted-foreground text-xs">
                        {linking === r.id ? (
                          "Linking…"
                        ) : already ? (
                          <span className="inline-flex items-center gap-1">
                            <Link2Icon aria-hidden className="size-3.5" /> Linked
                          </span>
                        ) : (
                          (pack?.displayName ?? r.packType)
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
