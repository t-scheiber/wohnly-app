import { useCallback, useEffect, useRef } from "react";
import { AppState, Platform } from "react-native";
import { useTranslation } from "react-i18next";
import { authClient } from "@/lib/auth/client";
import { useShoppingList, useTodos } from "@/lib/api/queries";
import { useHousehold } from "@/lib/hooks/useHousehold";
import { useTimeFormat } from "@/lib/hooks/useTimeFormat";
import { useUpcomingEvents } from "@/lib/hooks/useUpcomingEvents";
import { formatTime } from "@/lib/format/date";
import {
  clearWidgetData,
  reloadWidgets,
  syncEventsToWidget,
  syncShoppingToWidget,
  syncTodosToWidget,
  syncWidgetStrings,
} from "@/lib/widgets/widget-bridge";
import {
  toCalendarWidgetEvents,
  toShoppingWidgetItems,
  toTodoWidgetItems,
} from "@/lib/widgets/widget-payload";

const supportsWidgets = Platform.OS === "ios" || Platform.OS === "android";

/**
 * Feeds the home screen widgets with decrypted household todos, the rest of
 * today's events and the shopping list. Mount once in the signed-in app
 * layout. Writes when the data or language changes and again when the app
 * goes to the background, so the "Today" list drops finished events.
 * Clears the widgets on sign-out or without a household.
 */
export function useWidgetSync() {
  const { t, i18n } = useTranslation();
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const household = useHousehold();
  const { data: todosData } = useTodos();
  const { data: shoppingData } = useShoppingList();
  const { data: eventsData } = useUpcomingEvents();
  const timeFormat = useTimeFormat();

  const signedOut = !sessionPending && !session?.user?.id;
  const noHousehold = household.data?.hasHousehold === false;
  const active = !signedOut && !noHousehold && !!household.data?.hasHousehold;

  const push = useCallback(async () => {
    if (!supportsWidgets) return;
    if (signedOut || noHousehold) {
      await clearWidgetData();
      return;
    }
    if (!active) return;

    const lang = i18n.language;
    // Sections only update once their data has loaded, so a slow or failed
    // request never blanks a widget that already shows something.
    const writes: Promise<boolean>[] = [syncWidgetStrings()];
    if (todosData?.todos) {
      writes.push(syncTodosToWidget(toTodoWidgetItems(todosData.todos)));
    }
    if (shoppingData?.items) {
      writes.push(syncShoppingToWidget(toShoppingWidgetItems(shoppingData.items)));
    }
    if (eventsData?.events) {
      writes.push(
        syncEventsToWidget(
          toCalendarWidgetEvents(eventsData.events, {
            now: new Date(),
            formatTime: (d) => formatTime(d, lang, timeFormat),
            allDayLabel: t("widgets.allDay", "All day"),
          }),
        ),
      );
    }
    const changed = await Promise.all(writes);
    if (changed.some(Boolean)) await reloadWidgets();
  }, [signedOut, noHousehold, active, todosData, shoppingData, eventsData, i18n.language, timeFormat, t]);

  // Latest push for the AppState listener, without re-subscribing each render.
  const pushRef = useRef(push);
  useEffect(() => {
    pushRef.current = push;
    void push();
  }, [push]);

  useEffect(() => {
    if (!supportsWidgets) return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") void pushRef.current();
    });
    return () => sub.remove();
  }, []);

  // Leaving the signed-in app (sign-out, account deletion) empties the
  // widgets. A remount fills them again.
  useEffect(() => {
    if (!supportsWidgets) return;
    return () => {
      void clearWidgetData();
    };
  }, []);
}
