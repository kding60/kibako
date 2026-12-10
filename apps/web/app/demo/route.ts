import { createDemoEntryHandler } from "@/lib/server/demo/entry-route";
import { demoClientKey, demoEnabled, getDemoAccess } from "@/lib/server/demo/service";

// The public demo's door (spec 09 §2): a read-only session for the demo account, then Home.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = createDemoEntryHandler({
  enabled: demoEnabled,
  enter: (input) => getDemoAccess().enter(input),
  clientKey: demoClientKey,
});
