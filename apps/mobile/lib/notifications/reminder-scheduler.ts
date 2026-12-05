import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import {
  diffScheduledReminders,
  isEventReminderIdentifier,
  type PlannedReminder,
} from "./event-reminders";

const ANDROID_CHANNEL_ID = "event-reminders";

export interface ReminderToSchedule extends PlannedReminder {
  body: string;
  signature: string;
}

/** Local notifications do not exist on web or the desktop shell. */
export const supportsLocalReminders = Platform.OS === "ios" || Platform.OS === "android";

// Syncs and clears run one after another, so a clear on sign-out can never
// race a sync that is still scheduling the previous user's reminders.
let queue: Promise<void> = Promise.resolve();
function enqueue(task: () => Promise<void>): Promise<void> {
  queue = queue.then(task, task).catch(() => {
    // Reminder scheduling is best-effort.
  });
  return queue;
}

/** True when notifications may be shown. Never prompts. */
export async function hasNotificationPermission(): Promise<boolean> {
  if (!supportsLocalReminders) return false;
  try {
    const { status } = await Notifications.getPermissionsAsync();
    return status === "granted";
  } catch {
    return false;
  }
}

/**
 * Asks for notification permission. Call only right after the user chose a
 * reminder. Resolves false when declined or not available.
 */
export async function requestNotificationPermission(): Promise<boolean> {
  if (!supportsLocalReminders) return false;
  try {
    const current = await Notifications.getPermissionsAsync();
    if (current.status === "granted") return true;
    if (!current.canAskAgain) return false;
    const { status } = await Notifications.requestPermissionsAsync();
    return status === "granted";
  } catch {
    return false;
  }
}

async function ensureAndroidChannel(name: string) {
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL_ID, {
    name,
    importance: Notifications.AndroidImportance.HIGH,
    lightColor: "#0d9488",
  });
}

async function scheduledEventReminders() {
  const all = await Notifications.getAllScheduledNotificationsAsync();
  return all
    .filter((r) => isEventReminderIdentifier(r.identifier))
    .map((r) => ({
      identifier: r.identifier,
      signature:
        typeof r.content.data?.signature === "string"
          ? r.content.data.signature
          : null,
    }));
}

/**
 * Makes the scheduled event reminders match `reminders`: cancels removed or
 * changed ones and schedules new ones. Leaves other notifications alone.
 */
export function syncEventReminders(
  reminders: readonly ReminderToSchedule[],
  { channelName }: { channelName: string },
): Promise<void> {
  return enqueue(async () => {
    if (!supportsLocalReminders) return;
    const scheduled = await scheduledEventReminders();
    // Without permission nothing can be shown, so only clean up.
    const desired = (await hasNotificationPermission()) ? reminders : [];
    const { cancel, schedule } = diffScheduledReminders(scheduled, desired);

    await Promise.all(
      cancel.map((id) =>
        Notifications.cancelScheduledNotificationAsync(id).catch(() => {}),
      ),
    );
    if (schedule.length === 0) return;

    await ensureAndroidChannel(channelName);
    const byId = new Map(desired.map((r) => [r.identifier, r]));
    for (const id of schedule) {
      const r = byId.get(id);
      if (!r || r.fireAt.getTime() <= Date.now()) continue;
      try {
        await Notifications.scheduleNotificationAsync({
          identifier: r.identifier,
          content: {
            title: r.title,
            body: r.body,
            data: {
              type: "event_reminder",
              eventId: r.eventId,
              signature: r.signature,
            },
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: r.fireAt,
            channelId: ANDROID_CHANNEL_ID,
          },
        });
      } catch {
        // One bad reminder must not block the rest.
      }
    }
  });
}

/** Removes every event reminder from this device, e.g. on sign-out. */
export function clearEventReminders(): Promise<void> {
  return enqueue(async () => {
    if (!supportsLocalReminders) return;
    const scheduled = await scheduledEventReminders();
    await Promise.all(
      scheduled.map((r) =>
        Notifications.cancelScheduledNotificationAsync(r.identifier).catch(() => {}),
      ),
    );
  });
}
