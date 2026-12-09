"use client";

import { useCallback, useState } from "react";

/**
 * Whether the `<img>` for `src` failed to load (a deleted object, an expired session). `onError`
 * alone misses failures that happen before hydration attaches it (a server-rendered image whose
 * request fails fast), so the ref also checks on mount: a finished image with no pixels is broken.
 */
export function useImageFailure(src: string | undefined): {
  failed: boolean;
  ref: (img: HTMLImageElement | null) => void;
  onError: () => void;
} {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const ref = useCallback(
    (img: HTMLImageElement | null) => {
      if (img && src && img.complete && img.naturalWidth === 0) setFailedSrc(src);
    },
    [src],
  );
  const onError = useCallback(() => {
    if (src) setFailedSrc(src);
  }, [src]);
  return { failed: src !== undefined && failedSrc === src, ref, onError };
}
