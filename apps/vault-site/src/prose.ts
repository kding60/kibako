/** What a block of prose looks like from outside: the same at build time and in the browser. */
export const proseClass = (className?: string) => ["prose-note", className].filter(Boolean).join(" ");
