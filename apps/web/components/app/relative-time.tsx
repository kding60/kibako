import { formatDateValue } from "@/lib/view-utils/dates";

export function RelativeTime({
  value,
  now,
  className,
}: {
  value: Date | string;
  now?: Date;
  className?: string;
}) {
  const d = value instanceof Date ? value : new Date(value);
  const f = formatDateValue(d, "relative", now);
  if (!f) return null;
  return (
    <time dateTime={f.iso} title={f.title} className={className} suppressHydrationWarning>
      {f.text}
    </time>
  );
}
