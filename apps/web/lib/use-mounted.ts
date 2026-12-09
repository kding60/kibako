"use client";

import { type RefObject, useEffect, useRef } from "react";

/**
 * `true` while the component is mounted. Async handlers check it after every `await`, so a reply
 * that arrives after the user left (or a test unmounted the tree) runs no follow-up work: no state,
 * no toast, no navigation, no network call.
 */
export function useMountedRef(): RefObject<boolean> {
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}
