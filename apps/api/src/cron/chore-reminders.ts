import { sendChoreReminders } from "../lib/household-alerts.js";

/**
 * The server doesn't know anyone's time zone. 15:00 UTC is late afternoon in
 * Central Europe and during the day in the Americas, so nobody there is woken.
 */
export const REMINDER_HOUR_UTC = 15;
/** After a longer outage, a reminder this late is better skipped. */
const LAST_HOUR_UTC = 18;

export function startChoreReminders() {
  let running = false;
  let doneFor = "";

  async function tick() {
    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    const hour = now.getUTCHours();
    if (running || doneFor === day || hour < REMINDER_HOUR_UTC || hour >= LAST_HOUR_UTC) return;
    running = true;
    try {
      await sendChoreReminders(now);
      doneFor = day;
    } catch {
      // Database errors can include query details. Retry on the next tick.
      console.error("Chore reminders failed");
    } finally {
      running = false;
    }
  }

  void tick();
  return setInterval(tick, 5 * 60 * 1000).unref();
}
