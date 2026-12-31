import { usePreferences } from "@/lib/api/queries";
import type { TimeFormat } from "@/lib/format/date";

/** The "Time format" chosen in Settings. */
export function useTimeFormat(): TimeFormat {
  return usePreferences().data?.timeFormat ?? "24h";
}
