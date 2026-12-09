import { cn } from "@/lib/utils";

/** Wordmark: a small index-card glyph + name. Inherits its colour (paper on the rail, ink on paper). */
export function BrandMark({ className }: { className?: string }) {
  return (
    <a
      href="/"
      className={cn(
        "inline-flex min-h-6 items-center gap-2.5 rounded-sm font-heading font-medium text-[1.3125rem] leading-none tracking-[-0.01em] outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      <svg aria-hidden viewBox="0 0 22 22" className="size-[1.375rem] shrink-0">
        <rect
          x="2.75"
          y="5.75"
          width="16.5"
          height="12.5"
          rx="1.75"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <path
          d="M6.5 10.25h9M6.5 13.75h5.5"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          opacity="0.65"
        />
        <path
          d="M8.5 5.75V4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1.75"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        />
      </svg>
      <span translate="no">Kibako</span>
    </a>
  );
}
