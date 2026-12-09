import { cn } from "@/lib/utils";
import { linkLabel, SAFE_LINK_REL, safeHref } from "@/lib/view-utils/links";
import type { FieldProps } from "./types";

/** Only http(s)/mailto become anchors; anything else (javascript:, data:, …) renders as inert text. */
export function LinkField({ value, className }: FieldProps) {
  if (typeof value !== "string" || value.trim() === "") return null;
  const href = safeHref(value);
  if (!href) return <span className={cn("break-all text-muted-foreground", className)}>{value}</span>;
  return (
    <a
      href={href}
      title={href}
      target="_blank"
      rel={SAFE_LINK_REL}
      className={cn(
        "inline-block max-w-full truncate align-bottom text-primary underline decoration-primary/30 underline-offset-2 hover:decoration-primary",
        className,
      )}
    >
      {linkLabel(href)}
    </a>
  );
}
