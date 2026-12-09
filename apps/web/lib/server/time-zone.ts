import "server-only";
import { cookies } from "next/headers";
import { parseTimeZone, TIME_ZONE_COOKIE } from "@/lib/time-zone";

/** The viewer's time zone from the `tz` cookie (validated), UTC when it has not been set yet. */
export async function getTimeZone(): Promise<string> {
  return parseTimeZone((await cookies()).get(TIME_ZONE_COOKIE)?.value);
}
