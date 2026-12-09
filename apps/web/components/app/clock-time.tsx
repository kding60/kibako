import { clockTime, dateTimeText, fullDateTime } from "@/lib/view-utils/dates";

/**
 * When something happened, as a clock time ("2:14 PM", under a day heading) or a date and time
 * ("Dec 3, 2:14 PM"), in the viewer's zone. The machine-readable instant is in `dateTime` and the
 * full moment with its zone in `title`. Server-rendered with the zone from the `tz` cookie, so the
 * HTML is already right and there is nothing to correct after hydration.
 */
export function ClockTime({
  value,
  timeZone,
  withDate,
  now,
  className,
}: {
  value: Date | string;
  timeZone: string;
  withDate?: boolean;
  now?: Date;
  className?: string;
}) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return (
    <time dateTime={date.toISOString()} title={fullDateTime(date, timeZone)} className={className}>
      {withDate ? dateTimeText(date, timeZone, now) : clockTime(date, timeZone)}
    </time>
  );
}
