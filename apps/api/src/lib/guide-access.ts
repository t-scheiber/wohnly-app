import { prisma } from "./prisma.js";
import { eventListener } from "./events/listener.js";
import { publishEvent } from "./events/publisher.js";

const watchers = new Map<string, Set<() => void>>();

export function closeGuides(userId: string) {
  const active = watchers.get(userId);
  watchers.delete(userId);
  active?.forEach(close => close());
}

eventListener.on("event", event => {
  if (event.type === "guide.closed") closeGuides(event.userId);
  if (event.type === "household.device.removed") closeGuides(event.deviceUserId);
});
eventListener.on("disconnect", () => {
  for (const id of watchers.keys()) closeGuides(id);
});

export function watchGuides(userId: string, close: () => void) {
  let group = watchers.get(userId);
  if (!group) watchers.set(userId, group = new Set());
  if (group.size >= 8) {
    close();
    return () => {};
  }
  group.add(close);
  return () => {
    group.delete(close);
    if (!group.size && watchers.get(userId) === group) watchers.delete(userId);
  };
}

// A native client can purchase without first calling the API. Remove the
// positive proof before issuing that session, not when the webhook arrives.
// A cancelled checkout never re-establishes the proof.
export async function endGuideAccess(userId: string) {
  closeGuides(userId);
  await prisma.$transaction(async tx => {
    const { count } = await tx.user.updateMany({
      where: { id: userId, guideWebOnly: true }, data: { guideWebOnly: false },
    });
    if (count) await publishEvent(tx, { type: "guide.closed", userId });
  });
  closeGuides(userId);
}
