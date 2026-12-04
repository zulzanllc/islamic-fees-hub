import { format, isValid, parse } from "date-fns";
import { enUS } from "date-fns/locale";

/** Date-only records keep their calendar day; timestamps use the portal's Pakistan timezone. */
export function formatPortalDate(value?: string | Date | null, fallback = "—"): string {
  if (!value) return fallback;
  if (typeof value === "string") {
    for (const pattern of ["yyyy-MM-dd", "dd-MM-yyyy", "dd-MMM-yyyy"]) {
      const date = parse(value, pattern, new Date(2000, 0, 1), { locale: enUS });
      if (isValid(date) && format(date, pattern, { locale: enUS }).toLowerCase() === value.toLowerCase()) {
        return format(date, "dd-MMM-yyyy", { locale: enUS });
      }
    }
    // Never interpret ambiguous numeric dates or invalid calendar dates as timestamps.
    if (!/^\d{4}-\d{2}-\d{2}T/.test(value)) return fallback;
  }
  const date = value instanceof Date ? value : new Date(value);
  if (!isValid(date)) return fallback;
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Karachi", day: "2-digit", month: "short", year: "numeric" }).formatToParts(date);
  const part = (type: string) => parts.find(p => p.type === type)?.value;
  return `${part("day")}-${part("month")}-${part("year")}`;
}

export function formatPortalDateTime(value?: string | Date | null, fallback = "—", seconds = false): string {
  if (!value) return fallback;
  const date = value instanceof Date ? value : new Date(value);
  if (!isValid(date)) return fallback;
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit", ...(seconds ? { second: "2-digit" as const } : {}), hourCycle: "h23" }).format(date);
  return `${formatPortalDate(date, fallback)}, ${time} PKT`;
}
