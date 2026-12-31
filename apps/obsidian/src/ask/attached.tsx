// The files that go with a question: in the box, where each can be left out, and above the question itself.
import { cn } from "cn";
import { useEffect, useState } from "react";
import { Icon } from "../icon.tsx";
import type { Attached } from "./files.ts";

/** An address for as long as it is drawn. */
function usePicture({ kind, file }: Attached): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (kind !== "picture" || !file) return;
    const made = URL.createObjectURL(file);
    setUrl(made);
    return () => {
      setUrl(null);
      URL.revokeObjectURL(made);
    };
  }, [kind, file]);
  return url;
}

const ICONS = { picture: "image", pdf: "file-text", text: "file-text" };
const FILE = "flex h-7 min-w-0 max-w-full items-center gap-1.5 rounded-md bg-foreground/6 px-2 text-xs";

function Named({ of }: { of: Attached }) {
  return (
    <>
      <Icon name={ICONS[of.kind]} className="[&>svg]:size-3.5" />
      <span className="truncate">{of.name}</span>
      {of.isPart ? <span className="shrink-0 text-muted-foreground">in part</span> : null}
      {of.file ? null : <span className="shrink-0 text-muted-foreground">not kept</span>}
    </>
  );
}

function Leave({ of, leave }: { of: Attached; leave: () => void }) {
  const picture = usePicture(of);
  const what = of.isPart ? `The start of ${of.name}` : of.name;
  return (
    <button
      type="button"
      className={cn(
        "group text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring",
        of.kind === "picture"
          ? "relative size-14 overflow-hidden rounded-md border border-border bg-foreground/6"
          : [FILE, "hover:bg-foreground/10"],
      )}
      aria-label={`${what} goes along with your question. Leave it out`}
      onClick={leave}
    >
      {of.kind === "picture" ? (
        <>
          {picture ? <img src={picture} alt="" className="size-full object-cover" /> : null}
          <span className="absolute top-0.5 right-0.5 flex rounded-sm bg-card p-0.5 group-hover:bg-secondary">
            <Icon name="x" className="[&>svg]:size-3" />
          </span>
        </>
      ) : (
        <>
          <Named of={of} />
          <Icon name="x" className="text-muted-foreground [&>svg]:size-3.5" />
        </>
      )}
    </button>
  );
}

/** What goes with the next question, pictures first. */
export function ToSend({
  files,
  reading,
  leave,
}: {
  files: readonly Attached[];
  /** Not added yet: a large photo takes a moment. */
  reading: readonly File[];
  leave: (file: Attached) => void;
}) {
  const [first] = reading;
  const busy = first && (reading.length > 1 ? `Reading ${reading.length} files…` : `Reading ${first.name}…`);
  const count = files.length === 1 ? "1 file attached" : `${files.length} files attached`;
  const isPicture = ({ kind }: Attached) => kind === "picture";
  return (
    <>
      <p role="status" className="sr-only">
        {busy ?? (files.length > 0 ? count : "")}
      </p>
      {files.length > 0 ? (
        <ul
          aria-label="Attached"
          className="m-0 flex max-h-40 list-none flex-wrap items-end gap-1 overflow-y-auto p-1.5 pb-0"
        >
          {[...files.filter(isPicture), ...files.filter((file) => !isPicture(file))].map((file) => (
            <li key={file.id} className="flex min-w-0">
              <Leave of={file} leave={() => leave(file)} />
            </li>
          ))}
        </ul>
      ) : null}
      {busy ? (
        <p aria-hidden className="truncate px-3.5 pt-2 text-muted-foreground text-xs">
          {busy}
        </p>
      ) : null}
    </>
  );
}

function Sent({ of, alone }: { of: Attached; alone: boolean }) {
  const picture = usePicture(of);
  return of.kind === "picture" && of.file ? (
    <img
      src={picture ?? undefined}
      alt={of.name}
      title={of.name}
      className={cn(
        "rounded-lg border border-border bg-card object-contain",
        "max-w-full",
        alone ? "max-h-52" : "max-h-20",
      )}
    />
  ) : (
    <span className={cn(FILE, "text-muted-foreground")} title={of.name}>
      <Named of={of} />
    </span>
  );
}

/** What went with a question. */
export function WentAlong({ files = [] }: { files?: readonly Attached[] }) {
  if (files.length === 0) return null;
  return (
    <ul
      aria-label="Attached"
      className="m-0 flex max-w-[88%] list-none flex-wrap items-end justify-end gap-1 p-0"
    >
      {files.map((file) => (
        <li key={file.id} className="flex min-w-0 max-w-full">
          <Sent of={file} alone={files.length === 1} />
        </li>
      ))}
    </ul>
  );
}
