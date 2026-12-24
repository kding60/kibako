import { useContext, useState } from "react";
import { ViewHostContext } from "./host.ts";
import type { PatchResult } from "./types.ts";

/**
 * A value that shows what the person just made of it, until the note itself changes. `drawn` is what the
 * saved value was read from: a new one means the note was read again.
 */
export function usePress<T>(
  drawn: object,
  saved: T,
  save: ((value: T) => Promise<PatchResult>) | undefined,
): [T, (value: T) => void] {
  const { notify } = useContext(ViewHostContext);
  const [pressed, setPressed] = useState<{ on: object; value: T } | null>(null);
  const press = async (value: T) => {
    setPressed({ on: drawn, value });
    const result = await save?.(value);
    if (result?.ok !== false) return;
    setPressed(null);
    notify(result.message);
  };
  return [pressed?.on === drawn ? pressed.value : saved, (value) => void press(value)];
}
