import ReactMarkdown, { type Components } from "react-markdown";
import { cn } from "@/lib/utils";
import { SAFE_LINK_REL, safeHref } from "@/lib/view-utils/links";
import type { FieldProps } from "./types";

// No rehype-raw: raw HTML in the source is skipped (skipHtml), never parsed. Links go through the
// same allow-list as the `link` renderer; images render as their alt text (no remote loads).
const components: Components = {
  a: ({ href, children }) => {
    const safe = safeHref(href);
    if (!safe) return <span>{children}</span>;
    return (
      <a href={safe} target="_blank" rel={SAFE_LINK_REL}>
        {children}
      </a>
    );
  },
  img: ({ alt }) => (alt ? <span>{alt}</span> : null),
};

export function MarkdownField({ value, className }: FieldProps) {
  if (typeof value !== "string" || value.trim() === "") return null;
  return (
    <div className={cn("prose-note", className)}>
      <ReactMarkdown skipHtml components={components}>
        {value}
      </ReactMarkdown>
    </div>
  );
}
