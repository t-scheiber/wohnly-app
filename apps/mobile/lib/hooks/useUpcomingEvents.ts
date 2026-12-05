import { useEffect, useMemo, useState } from "react";
import { AppState } from "react-native";
import { useEvents } from "@/lib/api/queries";
import { upcomingEventsWindow } from "@/lib/notifications/event-reminders";

function localDayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

/**
 * Today's date as a key that changes at local midnight and when the app
 * returns to the foreground on a new day.
 */
export function useLocalDay(): string {
  const [day, setDay] = useState(() => localDayKey(new Date()));

  useEffect(() => {
    const refresh = () => setDay(localDayKey(new Date()));
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") refresh();
    });
    const now = new Date();
    const midnight = new Date(now);
    midnight.setHours(24, 0, 5, 0);
    const timer = setTimeout(refresh, midnight.getTime() - now.getTime());
    return () => {
      sub.remove();
      clearTimeout(timer);
    };
  }, [day]);

  return day;
}

/**
 * Decrypted events from the start of today for the next month. The reminder
 * scheduler and the widget sync share this query, so it loads once.
 */
export function useUpcomingEvents() {
  const day = useLocalDay();
  // `day` changes once per day, so the window and its query key stay stable.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const window = useMemo(() => upcomingEventsWindow(new Date()), [day]);
  const query = useEvents(window.startDate, window.endDate);
  return { ...query, day };
}
