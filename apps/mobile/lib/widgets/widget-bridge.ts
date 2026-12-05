import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import i18n from "../../i18n";
import {
  WIDGET_APP_GROUP,
  WIDGET_KEYS,
  buildWidgetStrings,
  type CalendarWidgetEvent,
  type ShoppingWidgetItem,
  type TodoWidgetItem,
  type WidgetStringsPayload,
} from "./widget-payload";

export type { CalendarWidgetEvent, ShoppingWidgetItem, TodoWidgetItem };

type WidgetKey = (typeof WIDGET_KEYS)[keyof typeof WIDGET_KEYS];
type WidgetValue =
  | TodoWidgetItem[]
  | CalendarWidgetEvent[]
  | ShoppingWidgetItem[]
  | WidgetStringsPayload;

const ANDROID_WIDGET_FOR_KEY: Partial<Record<WidgetKey, string>> = {
  [WIDGET_KEYS.todos]: "WohnlyTodos",
  [WIDGET_KEYS.events]: "WohnlyCalendar",
  [WIDGET_KEYS.shopping]: "WohnlyShoppingList",
};

type ExtensionStorageClass = typeof import("@bacons/apple-targets").ExtensionStorage;

/**
 * iOS writes go through @bacons/apple-targets' ExtensionStorage, which stores
 * JSON as `Data`. The Swift widget reads `UserDefaults.data(forKey:)`, which
 * returns nil for the JSON strings react-native-shared-group-preferences
 * writes, so the widget stayed empty with that library.
 * Loaded lazily so web and Android never touch the iOS-only module.
 */
function iosStorage(): { storage: InstanceType<ExtensionStorageClass>; Storage: ExtensionStorageClass } | null {
  if (Platform.OS !== "ios") return null;
  try {
    const { ExtensionStorage } = require("@bacons/apple-targets") as {
      ExtensionStorage: ExtensionStorageClass;
    };
    return { storage: new ExtensionStorage(WIDGET_APP_GROUP), Storage: ExtensionStorage };
  } catch {
    return null;
  }
}

/** Last JSON written per key, so unchanged data does not reload widgets. */
const lastWritten = new Map<WidgetKey, string>();

async function writeKey(key: WidgetKey, value: WidgetValue): Promise<boolean> {
  const json = JSON.stringify(value);
  if (lastWritten.get(key) === json) return false;
  try {
    if (Platform.OS === "ios") {
      const ios = iosStorage();
      if (!ios) return false;
      // ExtensionStorage's types only list string/number values; booleans
      // pass through to JSONSerialization unchanged.
      ios.storage.set(key, value as unknown as Record<string, string | number>);
    } else if (Platform.OS === "android") {
      await AsyncStorage.setItem(key, json);
      const widgetName = ANDROID_WIDGET_FOR_KEY[key];
      if (widgetName) requestAndroidWidgetUpdate(widgetName);
    } else {
      return false;
    }
    lastWritten.set(key, json);
    return true;
  } catch {
    // Widget sync is best-effort
    return false;
  }
}

/**
 * Write todo data to shared storage so native widgets can display it.
 * iOS: App Group UserDefaults. Android: AsyncStorage (read by widget task handler).
 */
export async function syncTodosToWidget(todos: TodoWidgetItem[]): Promise<boolean> {
  return writeKey(WIDGET_KEYS.todos, todos);
}

/** Write today's calendar events to shared storage for the widgets. */
export async function syncEventsToWidget(events: CalendarWidgetEvent[]): Promise<boolean> {
  return writeKey(WIDGET_KEYS.events, events);
}

/** Write shopping list data to shared storage for the widgets. */
export async function syncShoppingToWidget(items: ShoppingWidgetItem[]): Promise<boolean> {
  return writeKey(WIDGET_KEYS.shopping, items);
}

/**
 * Write localized UI strings so native widgets show headings and empty
 * states in the user's language.
 */
export async function syncWidgetStrings(): Promise<boolean> {
  return writeKey(
    WIDGET_KEYS.strings,
    buildWidgetStrings((key, options) => i18n.t(key, options) as string),
  );
}

/**
 * Request the OS to reload all Wohnly widgets.
 * Call after syncing data so widgets pick up changes promptly.
 */
export async function reloadWidgets(): Promise<void> {
  try {
    if (Platform.OS === "ios") {
      iosStorage()?.Storage.reloadWidget();
    } else if (Platform.OS === "android") {
      requestAndroidWidgetUpdate("WohnlyTodos");
      requestAndroidWidgetUpdate("WohnlyCalendar");
      requestAndroidWidgetUpdate("WohnlyShoppingList");
    }
  } catch {
    // Widget reload is best-effort
  }
}

/** Empties every widget, e.g. after sign-out or leaving the household. */
export async function clearWidgetData(): Promise<void> {
  const results = await Promise.all([
    syncTodosToWidget([]),
    syncEventsToWidget([]),
    syncShoppingToWidget([]),
  ]);
  if (results.some(Boolean)) await reloadWidgets();
}

function requestAndroidWidgetUpdate(widgetName: string) {
  try {
    const { requestWidgetUpdate } = require("react-native-android-widget");
    requestWidgetUpdate({ widgetName });
  } catch {
    // Android widget module not available
  }
}
