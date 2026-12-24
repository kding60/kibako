import { useCallback, useState } from "react";

/** Whether the `<img>` for `src` failed. The ref also catches a failure from before the page's script ran. */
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
