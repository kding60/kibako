import { getField } from "@core/vault/view";
import { cn } from "cn";
import { ImageIcon, XIcon } from "lucide-react";
import { useContext, useRef, useState } from "react";
import { buttonClass } from "../chrome/button.ts";
import { ViewHostContext } from "../host.ts";
import { isPresent } from "../utils/format.ts";
import { WritingContext } from "../write.tsx";
import { EditsContext } from "./edit.tsx";

/** A finger has no way to rest on a picture, so there its buttons are always in sight, and only their marks. */
const SMALL = "pointer-coarse:size-9 pointer-coarse:px-0";

/** Asks for a picture, puts it with the others and says how to link to it. */
export function PictureButton({
  id,
  words,
  small = false,
  onSet,
}: {
  id?: string;
  words: string;
  small?: boolean;
  onSet: (link: string) => void;
}) {
  const writing = useContext(WritingContext);
  const { notify } = useContext(ViewHostContext);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  if (!writing) return null;
  const take = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    const result = await writing.attach(file);
    setBusy(false);
    if (result.ok) onSet(result.link);
    else notify(result.message);
  };
  return (
    <>
      <button
        id={id}
        type="button"
        disabled={busy}
        className={cn(buttonClass.outline, small && SMALL)}
        onClick={() => input.current?.click()}
      >
        <ImageIcon aria-hidden />
        <span className={small ? "pointer-coarse:sr-only" : undefined}>{words}</span>
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          void take(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
    </>
  );
}

/** On the picture a page opens with: another one, or none. */
export function PictureEdit({ field }: { field: string }) {
  const edits = useContext(EditsContext);
  const { notify } = useContext(ViewHostContext);
  const edit = edits?.of.get(field);
  if (!edits || edit?.kind !== "image") return null;
  const save = async (link: string | null) => {
    const result = await edits.save(field, link);
    if (!result.ok) notify(result.message);
  };
  const there = isPresent(getField(edits.data, field));
  return (
    <div className="absolute top-3 right-3 z-10 flex flex-wrap justify-end gap-2 pointer-coarse:top-1.5 pointer-coarse:right-1.5 pointer-coarse:gap-1.5 opacity-0 transition-opacity duration-150 focus-within:opacity-100 group-hover/cover:opacity-100 pointer-coarse:opacity-100">
      <PictureButton
        words={there ? "Change" : `Add ${edit.label.toLowerCase()}`}
        small={there}
        onSet={(link) => void save(link)}
      />
      {there && !edit.required ? (
        <button type="button" className={cn(buttonClass.outline, SMALL)} onClick={() => void save(null)}>
          <XIcon aria-hidden className="hidden pointer-coarse:block" />
          <span className="pointer-coarse:sr-only">Remove</span>
        </button>
      ) : null}
    </div>
  );
}
