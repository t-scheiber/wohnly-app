import {
  addWeeks,
  addMonths,
  startOfDay,
  isBefore,
  isAfter,
} from "date-fns";

interface SubscriptionForSchedule {
  billingDate?: Date | string | null;
  frequency: string; // "weekly" | "biweekly" | "monthly" | "quarterly" | "yearly"
  active: boolean;
}

/**
 * Compute all billing dates for a subscription within a date range.
 * Returns empty array if billingDate is not set or subscription is inactive.
 */
export function getSubscriptionBillingDates(
  sub: SubscriptionForSchedule,
  rangeStart: Date,
  rangeEnd: Date
): Date[] {
  if (!sub.billingDate || !sub.active) return [];

  const anchor = startOfDay(new Date(sub.billingDate));
  const dates: Date[] = [];

  // Count every date from the first one. Stepping from the previous date would
  // turn the 31st into the 28th after February and keep it there.
  const billingDate = (n: number): Date => {
    switch (sub.frequency) {
      case "weekly": return addWeeks(anchor, n);
      case "biweekly": return addWeeks(anchor, n * 2);
      case "quarterly": return addMonths(anchor, n * 3);
      case "yearly": return addMonths(anchor, n * 12);
      default: return addMonths(anchor, n);
    }
  };

  for (let n = 0; ; n++) {
    const date = billingDate(n);
    if (isAfter(date, rangeEnd)) break;
    if (!isBefore(date, rangeStart)) dates.push(date);
  }

  return dates;
}
