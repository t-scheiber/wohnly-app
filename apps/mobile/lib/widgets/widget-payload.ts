/**
 * Builds the JSON the home screen widgets read. The shapes must match the
 * Swift `Codable` structs in targets/widget/index.swift exactly, because
 * JSONDecoder drops the whole list when one item is missing a field or has
 * the wrong type. Android widgets (lib/widgets/android) read the same JSON.
 *
 * No react-native or expo imports here, so node:test can cover it.
 */

/** App Group shared by the app and the widget extension. */
export const WIDGET_APP_GROUP = "group.app.wohnly";

/** UserDefaults (iOS) and AsyncStorage (Android) keys. */
export const WIDGET_KEYS = {
  todos: "widget_todos",
  events: "widget_events",
  shopping: "widget_shopping",
  strings: "widget_strings",
} as const;

/** Keeps the shared payload small. Widgets show at most 10 rows. */
export const WIDGET_MAX_ITEMS = 50;

/** Swift: struct TodoItem { id: String; title: String; completed: Bool } */
export interface TodoWidgetItem {
  id: string;
  title: string;
  completed: boolean;
}

/** Swift: struct CalendarEvent { id: String; title: String; time: String } */
export interface CalendarWidgetEvent {
  id: string;
  title: string;
  time: string;
}

/** Swift: struct ShoppingItem { id: String; name: String; quantity: String?; checked: Bool } */
export interface ShoppingWidgetItem {
  id: string;
  name: string;
  quantity?: string;
  checked: boolean;
}

/** Swift: struct WidgetStrings, all String; counts use a __COUNT__ placeholder. */
export interface WidgetStringsPayload {
  todosTitle: string;
  todosEmpty: string;
  calendarTitle: string;
  calendarEmpty: string;
  shoppingTitle: string;
  shoppingEmpty: string;
  itemsLeft: string;
  moreItems: string;
}

export const WIDGET_COUNT_PLACEHOLDER = "__COUNT__";

type DateLike = string | Date | null | undefined;

function time(value: DateLike): number {
  if (!value) return Number.NaN;
  return new Date(value).getTime();
}

/** Open todos, earliest due date first, undated ones last (newest first). */
export function toTodoWidgetItems(
  todos: readonly {
    id: string;
    title: string;
    completed: boolean;
    dueDate?: DateLike;
    createdAt?: DateLike;
  }[],
): TodoWidgetItem[] {
  return todos
    .filter((t) => !t.completed && typeof t.title === "string")
    .slice()
    .sort((a, b) => {
      const da = time(a.dueDate);
      const db = time(b.dueDate);
      const hasA = !Number.isNaN(da);
      const hasB = !Number.isNaN(db);
      if (hasA && hasB && da !== db) return da - db;
      if (hasA !== hasB) return hasA ? -1 : 1;
      return (time(b.createdAt) || 0) - (time(a.createdAt) || 0);
    })
    .slice(0, WIDGET_MAX_ITEMS)
    .map((t) => ({ id: String(t.id), title: t.title, completed: false }));
}

/** Unchecked items first, then checked ones, keeping list order. */
export function toShoppingWidgetItems(
  items: readonly {
    id: string;
    name: string;
    quantity?: string | null;
    checked: boolean;
  }[],
): ShoppingWidgetItem[] {
  const valid = items.filter((i) => typeof i.name === "string");
  return [...valid.filter((i) => !i.checked), ...valid.filter((i) => i.checked)]
    .slice(0, WIDGET_MAX_ITEMS)
    .map((i) => {
      const item: ShoppingWidgetItem = {
        id: String(i.id),
        name: i.name,
        checked: !!i.checked,
      };
      const quantity = i.quantity?.trim();
      if (quantity) item.quantity = quantity;
      return item;
    });
}

function startOfLocalDay(d: Date): Date {
  const s = new Date(d);
  s.setHours(0, 0, 0, 0);
  return s;
}

/**
 * Events still ahead today, for the "Today" widget. Timed events that have
 * already ended drop off. Events that started on an earlier day, and all-day
 * events, show the all-day label.
 */
export function toCalendarWidgetEvents(
  events: readonly {
    id: string;
    title: string;
    startDate: DateLike;
    endDate?: DateLike;
    allDay?: boolean | null;
  }[],
  {
    now,
    formatTime,
    allDayLabel,
  }: { now: Date; formatTime: (date: Date) => string; allDayLabel: string },
): CalendarWidgetEvent[] {
  const dayStart = startOfLocalDay(now).getTime();
  const dayEnd = dayStart + 24 * 60 * 60 * 1000;

  return events
    .map((e) => {
      const start = time(e.startDate);
      const endRaw = time(e.endDate);
      const end = Number.isNaN(endRaw) ? start : endRaw;
      return { e, start, end };
    })
    .filter(({ e, start, end }) => {
      if (Number.isNaN(start) || typeof e.title !== "string") return false;
      if (e.allDay) {
        // All-day dates are stored as a moment on the start/end day.
        const first = startOfLocalDay(new Date(start)).getTime();
        const last = startOfLocalDay(new Date(end)).getTime();
        return first < dayEnd && last >= dayStart;
      }
      if (start >= dayEnd) return false;
      // Timed: still running or starting later today.
      return Math.max(end, start) >= now.getTime();
    })
    .sort((a, b) => {
      const aAll = !!a.e.allDay || a.start < dayStart;
      const bAll = !!b.e.allDay || b.start < dayStart;
      if (aAll !== bAll) return aAll ? -1 : 1;
      return a.start - b.start;
    })
    .slice(0, WIDGET_MAX_ITEMS)
    .map(({ e, start }) => ({
      id: String(e.id),
      title: e.title,
      time:
        e.allDay || start < dayStart ? allDayLabel : formatTime(new Date(start)),
    }));
}

type Translate = (key: string, options?: Record<string, unknown>) => string;

/** Localized widget chrome. Counts stay as __COUNT__ for Swift to replace. */
export function buildWidgetStrings(t: Translate): WidgetStringsPayload {
  return {
    todosTitle: t("widgets.todosTitle"),
    todosEmpty: t("widgets.todosEmpty"),
    calendarTitle: t("widgets.calendarTitle"),
    calendarEmpty: t("widgets.calendarEmpty"),
    shoppingTitle: t("widgets.shoppingTitle"),
    shoppingEmpty: t("widgets.shoppingEmpty"),
    itemsLeft: t("widgets.itemsLeft", { count: WIDGET_COUNT_PLACEHOLDER }),
    moreItems: t("widgets.moreItems", { count: WIDGET_COUNT_PLACEHOLDER }),
  };
}
