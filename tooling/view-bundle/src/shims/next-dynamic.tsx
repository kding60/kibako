// `next/dynamic` for the shared views. The bundle is one file, so this resolves at once; the plugin's
// root holds the Suspense boundary.
import { type ComponentType, lazy } from "react";

export default function dynamic<P extends object>(load: () => Promise<ComponentType<P>>) {
  return lazy(async () => ({ default: await load() }));
}
