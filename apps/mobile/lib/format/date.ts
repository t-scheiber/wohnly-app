/**
 * Dates in the app's language. date-fns needs a locale file per language and
 * the app only shipped English and German, so 39 languages saw English dates.
 */
export function formatLongDate(date: Date, language: string): string {
  return date.toLocaleDateString(language, { year: "numeric", month: "long", day: "numeric" });
}

export type TimeFormat = "24h" | "12h";

/** How the "Time format" setting wants hours written, whatever the language usually does. */
export function timeOptions(timeFormat: TimeFormat): Intl.DateTimeFormatOptions {
  return timeFormat === "12h"
    ? { hour: "numeric", minute: "2-digit", hourCycle: "h12" }
    : { hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
}

export function formatTime(date: Date, language: string, timeFormat: TimeFormat): string {
  return date.toLocaleTimeString(language, timeOptions(timeFormat));
}

export function formatLongDateTime(date: Date, language: string, timeFormat: TimeFormat): string {
  return date.toLocaleString(language, {
    year: "numeric", month: "long", day: "numeric", ...timeOptions(timeFormat),
  });
}

const two = (n: number) => String(n).padStart(2, "0");

/** The value format of `<input type="date">` and `<input type="datetime-local">`, in local time. */
export function toInputValue(date: Date | undefined, withTime: boolean): string {
  if (!date) return "";
  const day = `${String(date.getFullYear()).padStart(4, "0")}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
  return withTime ? `${day}T${two(date.getHours())}:${two(date.getMinutes())}` : day;
}

/**
 * Reads such an input. Returns null while the date is incomplete: typing the
 * year 2027 passes through 0002, 0020 and 0202 first. Without a time in the
 * text, the time of `base` stays.
 */
export function fromInputValue(text: string, base: Date): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(text);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (year < 1900) return null;
  const date = new Date(base);
  date.setFullYear(year, month - 1, day);
  if (match[4]) date.setHours(Number(match[4]), Number(match[5]), 0, 0);
  return date.getMonth() === month - 1 ? date : null;
}
