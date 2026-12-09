import { z } from "zod";

/** Calendar-valid date "YYYY-MM-DD" (rejects 2026-02-30, accepts 2024-02-29 but not 2025-02-29). */
export const isoDate = z.iso.date({ error: "Use a real calendar date as YYYY-MM-DD" });

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]; // Feb 29 allowed: year unknown

/** "--MM-DD" with a day that exists in some year (so "--02-29" is fine, "--02-30" / "--04-31" are not). */
function isValidMonthDay(value: string): boolean {
  const m = /^--(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const month = Number(m[1]);
  const day = Number(m[2]);
  return month >= 1 && month <= 12 && day >= 1 && day <= (DAYS_IN_MONTH[month - 1] ?? 0);
}

const MONTH_DAY_MESSAGE = 'Use a real date as YYYY-MM-DD, or "--MM-DD" if the year is unknown';

/** "YYYY-MM-DD" (calendar-valid), or "--MM-DD" when the year is unknown (ISO 8601 truncated form). */
export const isoDateOrMonthDay = z
  .string()
  .regex(/^(\d{4}|-)-\d{2}-\d{2}$/, MONTH_DAY_MESSAGE)
  .refine((value) => isValidMonthDay(value) || isoDate.safeParse(value).success, MONTH_DAY_MESSAGE);
