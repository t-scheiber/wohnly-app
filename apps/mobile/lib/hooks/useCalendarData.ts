import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { startOfMonth, endOfMonth, format, isSameDay, eachDayOfInterval, max, min, startOfDay } from "date-fns";
import { useEvents, useChores, useSubscriptions } from "@/lib/api/queries";
import { getChoreOccurrences, getSubscriptionBillingDates } from "@wohnly/shared";
import { formatTime } from "@/lib/format/date";
import { useTimeFormat } from "@/lib/hooks/useTimeFormat";
import { formatCurrency } from "@/lib/format/currency";
import type { DayMarkers } from "@/components/calendar/CalendarMonthView";
import type { CalendarItem } from "@/components/calendar/CalendarDayAgenda";

interface Filters {
  events: boolean;
  chores: boolean;
  subscriptions: boolean;
  device: boolean;
}

interface DeviceEvent {
  id: string;
  title: string;
  startDate: Date;
  endDate: Date;
  allDay: boolean;
  location?: string;
  calendarColor: string;
}

export function useCalendarData(month: Date, filters: Filters, deviceEvents?: DeviceEvent[]) {
  const { t, i18n } = useTranslation();
  const timeFormat = useTimeFormat();
  const monthStart = startOfMonth(month);
  const monthEnd = endOfMonth(month);

  const { data: eventsData, refetch: refetchEvents, isLoading: eventsLoading } = useEvents(
    monthStart.toISOString(),
    monthEnd.toISOString()
  );
  const { data: choresData, refetch: refetchChores, isLoading: choresLoading } = useChores();
  const { data: subsData, refetch: refetchSubs, isLoading: subsLoading } = useSubscriptions();

  // Numbers, so the list below is only rebuilt when the month really changes.
  const monthStartTime = monthStart.getTime();
  const monthEndTime = monthEnd.getTime();
  const { markedDates, allItems } = useMemo(() => {
    const monthStart = new Date(monthStartTime);
    const monthEnd = new Date(monthEndTime);
    const marks: Record<string, DayMarkers> = {};
    const items: { date: string; item: CalendarItem }[] = [];

    const ensureDay = (dateStr: string) => {
      if (!marks[dateStr]) marks[dateStr] = {};
    };

    // Events
    if (filters.events && eventsData?.events) {
      for (const event of eventsData.events) {
        const start = max([startOfDay(new Date(event.startDate)), monthStart]);
        const end = min([startOfDay(new Date(event.endDate ?? event.startDate)), monthEnd]);
        if (end < start) continue;
        for (const day of eachDayOfInterval({ start, end })) {
        const dateStr = format(day, "yyyy-MM-dd");
        ensureDay(dateStr);
        marks[dateStr].events = true;
        items.push({
          date: dateStr,
          item: {
            id: event.id,
            type: "event",
            title: event.title,
            time: event.allDay ? undefined : formatTime(new Date(event.startDate), i18n.language, timeFormat),
            allDay: event.allDay,
            subtitle: event.location ?? undefined,
            color: event.color ?? undefined,
          },
        });
      }
    }

    }

    // Chores
    if (filters.chores && choresData?.chores) {
      for (const chore of choresData.chores) {
        const occurrences = getChoreOccurrences(
          {
            frequency: chore.frequency,
            dayOfWeek: chore.dayOfWeek,
            dayOfMonth: chore.dayOfMonth,
            lastCompleted: chore.lastDone,
            createdAt: chore.createdAt,
          },
          monthStart,
          monthEnd
        );
        for (const occ of occurrences) {
          const dateStr = format(occ, "yyyy-MM-dd");
          ensureDay(dateStr);
          marks[dateStr].chores = true;
          const isDone = chore.lastDone
            ? isSameDay(new Date(chore.lastDone), occ) || new Date(chore.lastDone) > occ
            : false;
          items.push({
            date: dateStr,
            item: {
              id: `chore-${chore.id}-${dateStr}`,
              type: "chore",
              title: chore.title,
              subtitle: t(`chores.${chore.frequency}`, { defaultValue: chore.frequency }),
              done: isDone,
            },
          });
        }
      }
    }

    // Subscriptions
    if (filters.subscriptions && subsData?.subscriptions) {
      for (const sub of subsData.subscriptions) {
        const billingDates = getSubscriptionBillingDates(
          {
            billingDate: sub.billingDate,
            frequency: sub.frequency,
            active: sub.active,
          },
          monthStart,
          monthEnd
        );
        for (const bd of billingDates) {
          const dateStr = format(bd, "yyyy-MM-dd");
          ensureDay(dateStr);
          marks[dateStr].subscriptions = true;
          items.push({
            date: dateStr,
            item: {
              id: `sub-${sub.id}-${dateStr}`,
              type: "subscription",
              title: sub.name,
              subtitle: formatCurrency(sub.amount, sub.currency),
            },
          });
        }
      }
    }

    // Device calendar events
    if (filters.device && deviceEvents) {
      for (const de of deviceEvents) {
        const dateStr = format(new Date(de.startDate), "yyyy-MM-dd");
        ensureDay(dateStr);
        marks[dateStr].device = true;
        items.push({
          date: dateStr,
          item: {
            id: `device-${de.id}`,
            type: "device",
            title: de.title,
            time: de.allDay ? undefined : formatTime(new Date(de.startDate), i18n.language, timeFormat),
            allDay: de.allDay,
            subtitle: de.location,
            color: de.calendarColor,
          },
        });
      }
    }

    return { markedDates: marks, allItems: items };
  }, [eventsData, choresData, subsData, deviceEvents, filters, monthStartTime, monthEndTime, t, i18n.language, timeFormat]);

  const getItemsForDate = (date: Date): CalendarItem[] => {
    const dateStr = format(date, "yyyy-MM-dd");
    return allItems.filter((i) => i.date === dateStr).map((i) => i.item);
  };

  const refetch = async () => {
    await Promise.all([refetchEvents(), refetchChores(), refetchSubs()]);
  };

  return {
    markedDates,
    getItemsForDate,
    isLoading: eventsLoading || choresLoading || subsLoading,
    refetch,
  };
}
