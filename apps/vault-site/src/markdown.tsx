import { SAFE_LINK_REL, safeHref } from "@core/views";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { proseClass } from "./prose.ts";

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

/** Prose with tables. Raw HTML is skipped, images are their words, and links between notes stay in the tab. */
export function Markdown({ value, className }: { value: string; className?: string }) {
  return (
    <div className={proseClass(className)}>
      <ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={components}>
        {value}
      </ReactMarkdown>
    </div>
  );
}
