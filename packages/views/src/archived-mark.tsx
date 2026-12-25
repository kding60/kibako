import { isArchived } from "@core/vault/view";
import { cn } from "cn";
import { ArchiveIcon } from "lucide-react";
import type { ViewRecord } from "./types.ts";

/** Says of a note among others that it was put away. */
export function ArchivedMark({ record, className }: { record: ViewRecord; className?: string }) {
  if (!isArchived(record)) return null;
  return (
    <p
      className={cn(
        "flex items-center gap-1.5 text-muted-foreground text-xs group-data-[archived=only]/shown:hidden",
        className,
      )}
    >
      <ArchiveIcon aria-hidden className="size-3.5" />
      Archived
    </p>
  );
}
