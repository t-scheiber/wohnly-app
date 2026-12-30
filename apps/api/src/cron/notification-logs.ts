import { cleanupOldNotifications } from "../lib/push.js";

const hour = 60 * 60 * 1000;

export function startNotificationLogCleanup() {
  let running = false;

  async function sweep() {
    if (running) return;
    running = true;
    try {
      const { count } = await cleanupOldNotifications();
      console.info("Notification logs expired:", count);
    } catch {
      // Database errors can include query details. Retry on the next tick.
      console.error("Notification log cleanup failed");
    } finally {
      running = false;
    }
  }

  void sweep();
  return setInterval(sweep, hour).unref();
}
