import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { useTranslation } from "react-i18next";
import { authClient } from "@/lib/auth/client";
import { useHouseholdMembers } from "@/lib/api/queries";
import { useHousehold } from "@/lib/hooks/useHousehold";
import { useTimeFormat } from "@/lib/hooks/useTimeFormat";
import { useUpcomingEvents } from "@/lib/hooks/useUpcomingEvents";
import { formatTime, timeOptions } from "@/lib/format/date";
import {
  planEventReminders,
  reminderBodyKind,
  reminderSignature,
  type PlannedReminder,
} from "./event-reminders";
import {
  clearEventReminders,
  supportsLocalReminders,
  syncEventReminders,
} from "./reminder-scheduler";

/**
 * Keeps local notifications for event reminders in step with the events
 * this user can see. Mount once in the signed-in app layout.
 *
 * Runs after events load or change (create, edit and delete invalidate the
 * events query), when the language changes and when the app returns to the
 * foreground. Clears all reminders on sign-out or without a household.
 */
export function useEventReminders() {
  const { t, i18n } = useTranslation();
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const household = useHousehold();
  const { data: eventsData } = useUpcomingEvents();
  const timeFormat = useTimeFormat();
  const { data: membersData } = useHouseholdMembers();
  const [foregroundTick, setForegroundTick] = useState(0);

  const signedOut = !sessionPending && !session?.user?.id;
  const noHousehold = household.data?.hasHousehold === false;
  const currentMemberId =
    membersData?.members?.find((m) => m.isCurrentUser)?.id ?? null;

  useEffect(() => {
    if (!supportsLocalReminders) return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") setForegroundTick((n) => n + 1);
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!supportsLocalReminders) return;
    if (signedOut || noHousehold) {
      void clearEventReminders();
      return;
    }
    if (!eventsData?.events) return;

    const lang = i18n.language;
    const time = (d: Date) => formatTime(d, lang, timeFormat);
    const dayAndTime = (d: Date) =>
      d.toLocaleString(lang, {
        weekday: "short",
        day: "numeric",
        month: "short",
        ...timeOptions(timeFormat),
      });
    const day = (d: Date) =>
      d.toLocaleDateString(lang, { weekday: "short", day: "numeric", month: "short" });

    const bodyFor = (r: PlannedReminder): string => {
      switch (reminderBodyKind(r)) {
        case "startsNow":
          return t("events.reminderStartsNow", "Starting now");
        case "startsToday":
          return t("events.reminderStartsAt", "Starts at {{time}}", { time: time(r.anchor) });
        case "startsLater":
          return t("events.reminderStartsOn", "Starts {{date}}", { date: dayAndTime(r.anchor) });
        case "allDayToday":
          return t("events.reminderAllDayToday", "All day today");
        case "allDayLater":
          return t("events.reminderAllDayOn", "All day, {{date}}", { date: day(r.anchor) });
      }
    };

    const planned = planEventReminders(eventsData.events, {
      now: new Date(),
      currentMemberId,
    }).map((r) => {
      const body = bodyFor(r);
      return { ...r, body, signature: reminderSignature(r, body) };
    });

    void syncEventReminders(planned, {
      channelName: t("events.reminderChannel", "Event reminders"),
    });
  }, [signedOut, noHousehold, eventsData, currentMemberId, i18n.language, timeFormat, t, foregroundTick]);

  // Leaving the signed-in app (sign-out, account deletion) must not leave
  // decrypted event titles scheduled on this device. A remount syncs again.
  useEffect(() => {
    if (!supportsLocalReminders) return;
    return () => {
      void clearEventReminders();
    };
  }, []);
}
