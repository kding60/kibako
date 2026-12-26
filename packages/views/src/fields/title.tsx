import { cn } from "cn";
import { useContext, useEffect, useRef, useState } from "react";
import { ViewHostContext } from "../host.ts";
import { WritingContext } from "../write.tsx";
import { ROOM } from "./spot.ts";
import { Line } from "./type-in.tsx";

/** The note's title, which is its file's name: typed where it stands. */
export function Title({ value }: { value: string }) {
  const writing = useContext(WritingContext);
  const { notify } = useContext(ViewHostContext);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState<{ on: string; words: string } | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const back = useRef(false);
  useEffect(() => {
    if (!open && back.current) opener.current?.focus();
    back.current = false;
  }, [open]);
  if (!writing) return value;
  const shown = typed?.on === value ? typed.words : value;
  const rename = async (words: string) => {
    setTyped({ on: value, words });
    const result = await writing.rename(words);
    if (result.ok) return;
    setTyped(null);
    notify(result.message);
  };
  if (open)
    return (
      <Line
        value={shown}
        label="Title"
        className="w-full"
        onDone={(words, key) => {
          back.current = key;
          setOpen(false);
          // A note is never without a name.
          if (words) void rename(words);
        }}
      />
    );
  return (
    <button
      ref={opener}
      type="button"
      title="Rename"
      onClick={() => setOpen(true)}
      className={cn(
        ROOM,
        "cursor-text rounded-sm text-left [font:inherit] [letter-spacing:inherit] hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-ring",
      )}
    >
      {shown}
    </button>
  );
}
