import { SearchIcon } from "lucide-react";

/** GET form: lexical search through RecordService.search, no JS required. */
export function SearchBox({
  action,
  query,
  layout,
  placeholder,
  keep,
}: {
  action: string;
  query?: string;
  layout?: string;
  placeholder: string;
  /** Other parameters a search keeps, e.g. a collection filter `{ kind: "book" }`. */
  keep?: Record<string, string>;
}) {
  return (
    <search className="w-full sm:w-72">
      <form action={action} method="get" className="relative">
        <SearchIcon
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <input
          type="search"
          name="q"
          autoComplete="off"
          enterKeyHint="search"
          defaultValue={query}
          placeholder={`${placeholder}…`}
          aria-label={placeholder}
          className="field pl-9"
        />
        {layout ? <input type="hidden" name="layout" value={layout} /> : null}
        {Object.entries(keep ?? {}).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
      </form>
    </search>
  );
}
