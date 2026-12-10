import type { Metadata } from "next";
import { ActivityList } from "@/components/app/activity-list";
import { PageHeader } from "@/components/app/page-header";
import { getServices } from "@/lib/server/container";
import { requireUser } from "@/lib/server/session";
import { getTimeZone } from "@/lib/server/time-zone";
import { unwrap } from "@/lib/view-utils/result";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Activity" };

export default async function ActivityPage() {
  const user = await requireUser();
  const services = getServices(user);
  const [activityR, settingsR, timeZone] = await Promise.all([
    services.history.recentActivity(user.id, 100),
    services.packSettings.list(user.id),
    getTimeZone(),
  ]);
  const packs = Object.fromEntries(
    unwrap(settingsR).packs.map((p) => [p.packType, { displayName: p.displayName, icon: p.icon }]),
  );
  return (
    <div>
      <PageHeader
        title="Activity"
        description="Every change across your packs, newest first. Open a record’s history to undo a change."
      />
      <ActivityList items={unwrap(activityR).items} packs={packs} byDay timeZone={timeZone} />
    </div>
  );
}
