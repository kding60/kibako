// The web app's markdown field, plus tables, and links between published notes that stay in the tab.
// Raw HTML is skipped and images are shown as their words, as there.
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { SAFE_LINK_REL, safeHref } from "@/lib/view-utils/links";

const components: Components = {
  a: ({ href, children }) => {
    if (href && /^\/(?!\/)/.test(href)) return <a href={href}>{children}</a>;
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

export function MarkdownField({ value, className }: { value: unknown; className?: string }) {
  if (typeof value !== "string" || value.trim() === "") return null;
  return (
    <div className={["prose-note", className].filter(Boolean).join(" ")}>
      <ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={components}>
        {value}
      </ReactMarkdown>
    </div>
  );
}
