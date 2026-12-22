import { Link2Icon } from "lucide-react";
import { defaultDetailHref, type ViewRecord } from "./types";

/** "Sarah Jenkins, Aisha Bello +2": the connected records, each a link above the card's own. */
export function Connections({
  record,
  max = 3,
  icon = false,
}: {
  record: ViewRecord;
  max?: number;
  /** A link icon ahead of the names, where no column heading says what they are. */
  icon?: boolean;
}) {
  const all = record.connections ?? [];
  if (all.length === 0) return null;
  const shown = all.slice(0, max);
  const rest = all.length - shown.length;
  return (
    <div className="flex items-start gap-1.5 text-sm">
      {icon ? (
        <Link2Icon aria-hidden className="mt-[0.1875rem] size-3.5 shrink-0 text-muted-foreground" />
      ) : null}
      <ul aria-label="Connected" className="flex min-w-0 flex-wrap gap-x-1.5">
        {shown.map((c, i) => (
          <li key={c.id} className="flex min-w-0 max-w-full">
            <a
              href={defaultDetailHref(c)}
              className="relative z-10 truncate rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              {c.title}
            </a>
            {i < shown.length - 1 ? "," : null}
          </li>
        ))}
        {rest > 0 ? <li className="text-muted-foreground">+{rest}</li> : null}
      </ul>
    </div>
  );
}
