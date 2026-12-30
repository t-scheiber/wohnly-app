import { prisma } from "./prisma.js";
import { loadPlanningContext } from "./chore-planning.js";
import { projectWorkload } from "./chore-workload.js";
import { resolveMemberDisplayName } from "./member-name.js";
import { sendPushNotification } from "./push.js";

/**
 * Pushes about shared expenses and chores that are due.
 *
 * The text never carries a title or an amount: titles are usually encrypted,
 * and push text passes through Apple and Google.
 */

type Preference = "expenseAlerts" | "choreReminders";

/** Language per user, for those who left this kind of push switched on. */
async function recipients(userIds: string[], preference: Preference) {
  if (userIds.length === 0) return [];
  const users = await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: {
      id: true,
      lang: true,
      preferences: { select: { pushEnabled: true, expenseAlerts: true, choreReminders: true } },
    },
  });
  // Without a saved row the defaults apply, and both are on.
  return users.filter((u) => !u.preferences || (u.preferences.pushEnabled && u.preferences[preference]));
}

/** Tells everyone who shares a new expense, except the person who entered it. */
export async function alertExpenseAdded(expense: {
  id: string;
  householdId: string;
  paidById: string;
  splits: { memberId: string }[];
}, actorUserId: string): Promise<void> {
  try {
    const members = await prisma.householdMember.findMany({
      where: { householdId: expense.householdId },
      select: { id: true, userId: true, displayName: true, user: { select: { name: true } } },
    });
    const actor = members.find((m) => m.userId === actorUserId);
    if (!actor) return;
    const sharing = new Set(expense.splits.map((s) => s.memberId));
    const involved = members.filter(
      (m) => m.userId !== actorUserId && (sharing.has(m.id) || m.userId === expense.paidById),
    );
    const name = resolveMemberDisplayName(actor);

    for (const user of await recipients(involved.map((m) => m.userId), "expenseAlerts")) {
      await sendPushNotification(user.id, {
        ...(user.lang === "de"
          ? { title: "Neue gemeinsame Ausgabe", body: `${name} hat eine Ausgabe eingetragen, an der du beteiligt bist.` }
          : { title: "New shared expense", body: `${name} added an expense you share.` }),
        data: { type: "expense_added", expenseId: expense.id, url: "/finances/expenses" },
      });
    }
  } catch {
    // Push is best effort; the expense itself is already saved.
    console.error("[alerts] expense push failed");
  }
}

/** Reminds everyone with an open chore today, at most once per UTC day. */
export async function sendChoreReminders(now = new Date()): Promise<number> {
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const [households, alreadySent] = await Promise.all([
    prisma.household.findMany({
      where: { chores: { some: {} }, members: { some: { user: { pushTokens: { some: {} } } } } },
      select: { id: true },
    }),
    prisma.notificationLog.findMany({
      where: { type: "chore_due", sentAt: { gte: today } },
      select: { userId: true },
    }),
  ]);
  const reminded = new Set(alreadySent.map((log) => log.userId));

  // Someone can live in two households, so count first and send one push.
  const due = new Map<string, number>();
  for (const household of households) {
    const { chores, members, swaps, breakWindow } = await loadPlanningContext(prisma, household.id);
    const { occurrences } = projectWorkload(chores, swaps, members.map((m) => m.id), { from: now, days: 1, breakWindow });
    for (const occurrence of occurrences) {
      for (const member of members) {
        if (occurrence.memberIds.includes(member.id)) due.set(member.userId, (due.get(member.userId) ?? 0) + 1);
      }
    }
  }

  let sent = 0;
  for (const user of await recipients([...due.keys()].filter((id) => !reminded.has(id)), "choreReminders")) {
    const count = due.get(user.id)!;
    const body = user.lang === "de"
      ? count === 1 ? "Heute steht noch eine Aufgabe an." : `Heute stehen noch ${count} Aufgaben an.`
      : count === 1 ? "You still have a chore to do today." : `You still have ${count} chores to do today.`;
    try {
      await sendPushNotification(user.id, {
        title: user.lang === "de" ? "Haushalt heute" : "Chores today",
        body,
        data: { type: "chore_due", url: "/chores" },
      });
      sent++;
    } catch {
      console.error("[alerts] chore push failed");
    }
  }
  return sent;
}
