import type { ApprovedVia, RevisionActorKind } from "@core/domain";
import { cn } from "@/lib/utils";
import { actorLabel } from "@/lib/view-utils/revisions";

/**
 * Who wrote a change. Agents get a filled diamond in the agent hue plus the client name
 * ("Claude Code"); the user gets a hollow circle and "You". Approved suggestions say how they
 * were approved ("Claude Code · approved by you", "Approved in chat (Claude)"), so an approval
 * never looks like the agent edited the record on its own. A system change (spec 08) is "Link
 * preview" with a chain-link mark in pencil. Used everywhere a revision appears.
 */
export function Provenance({
  actor,
  detail,
  approvedVia,
  className,
}: {
  actor: RevisionActorKind;
  detail: string | null;
  approvedVia?: ApprovedVia | null;
  className?: string;
}) {
  const label = actorLabel({ actor, actorDetail: detail, approvedVia });
  return (
    // Inline, not a flex box: the mark sits on the text's own baseline wherever the label is used.
    <span className={cn("whitespace-nowrap", className)}>
      {actor === "system" ? (
        // Spec 08: the server's own change (the photo from a recipe's link): a small chain link in
        // pencil, never the agent's blue.
        <svg
          aria-hidden
          viewBox="0 0 10 10"
          className="mr-1.5 inline-block size-2.5 align-[-0.03em] text-muted-foreground"
        >
          <path
            d="M4.2 5.8 5.8 4.2M3.6 4.4 2.5 5.5a1.6 1.6 0 0 0 2.3 2.3l1.1-1.1M6.4 5.6l1.1-1.1a1.6 1.6 0 0 0-2.3-2.3L4.1 3.3"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
        </svg>
      ) : actor === "agent" ? (
        <svg
          aria-hidden
          viewBox="0 0 10 10"
          className="mr-1.5 inline-block size-2.5 align-[-0.03em] text-agent"
        >
          <path d="M5 0.5 9.5 5 5 9.5 0.5 5Z" fill="currentColor" />
        </svg>
      ) : (
        <svg
          aria-hidden
          viewBox="0 0 10 10"
          className="mr-1.5 inline-block size-2.5 align-[-0.03em] text-muted-foreground"
        >
          <circle cx="5" cy="5" r="3.75" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      )}
      <span className={actor === "agent" ? "text-agent" : undefined}>{label}</span>
    </span>
  );
}

export { agentName, OPERATION_VERB } from "@/lib/view-utils/revisions";
