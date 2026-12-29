import { prisma } from "./prisma.js";
import { checkCollection, keyExpiry, openKey, publisherId, renewKey, sealKey, windowsConfig } from "./windows-store.js";

const hour = 3600000;
type Config = NonNullable<ReturnType<typeof windowsConfig>>;

function storedKey(config: Config, userId: string, itemId: string, key: string) {
  const expiry = keyExpiry(config, key, publisherId(userId));
  return {
    encryptedKey: sealKey(config, userId, itemId, key),
    renewAt: new Date(expiry - 7 * 24 * hour),
    keyExpiresAt: new Date(expiry),
  };
}

function grant(config: Config, userId: string, itemId: string, key: string, end: number, verifiedAt: Date) {
  return {
    ...storedKey(config, userId, itemId, key),
    verifiedAt,
    validUntil: new Date(Math.min(end, verifiedAt.getTime() + 24 * hour)),
    nextCheck: new Date(verifiedAt.getTime() + 6 * hour),
  };
}

export async function claimWindowsPurchase(config: Config, userId: string, key: string) {
  const started = new Date();
  const result = await checkCollection(config, userId, key);
  // A different Store account or an empty restore must not revoke a previous
  // grant. Only a recheck with the original bound key can do that.
  const item = result.licenses[0];
  if (!item) return false;
  const { itemId, end } = item;
  const data = grant(config, userId, itemId, key, end, started);
  return prisma.$transaction(async tx => {
    await tx.windowsPurchase.createMany({ data: [{ itemId, userId, ...data }], skipDuplicates: true });
    await tx.windowsPurchase.updateMany({
      where: { userId, itemId, verifiedAt: { lt: started } }, data,
    });
    const row = await tx.windowsPurchase.findUniqueOrThrow({ where: { itemId } });
    return row.userId === userId && row.validUntil > new Date();
  });
}

// Microsoft's Collections query runs only on a request for this account.
export async function refreshWindowsPurchases(userId: string) {
  const config = windowsConfig();
  if (!config) return;
  const due = await prisma.windowsPurchase.findMany({
    where: { userId, nextCheck: { lte: new Date() } },
  });
  for (const row of due) {
    if (!row.encryptedKey) continue;
    const { itemId, verifiedAt, nextCheck } = row;
    const where = { itemId, userId, verifiedAt, nextCheck, encryptedKey: row.encryptedKey };
    try {
      const key = openKey(config, userId, itemId, row.encryptedKey);
      const started = new Date();
      const result = await checkCollection(config, userId, key);
      const owned = result.licenses.find(item => item.itemId === itemId);
      // A newer restore wins over any earlier in-flight reconciliation.
      await prisma.windowsPurchase.updateMany({ where, data: owned
        ? grant(config, userId, itemId, result.key, owned.end, started)
        : { encryptedKey: null, nextCheck: null, renewAt: null, keyExpiresAt: null, verifiedAt: started, validUntil: started },
      });
    } catch {
      // Neither extend nor permanently revoke access on transport errors.
      await prisma.windowsPurchase.updateMany({ where, data: { nextCheck: new Date(Date.now() + hour) } });
      console.warn("Microsoft Store recheck failed. Retry scheduled.");
    }
  }
}

// Renewal keeps a dormant customer's key usable. It never grants access or
// updates verification dates. Refunds are checked on the next access request.
export async function renewWindowsKeys() {
  const config = windowsConfig();
  if (!config) return;
  const rows = await prisma.windowsPurchase.findMany({
    where: { renewAt: { lte: new Date() } }, orderBy: { renewAt: "asc" }, take: 50,
  });
  for (const { itemId, userId, encryptedKey, renewAt, keyExpiresAt } of rows) {
    if (!encryptedKey) continue;
    const where = { itemId, userId, encryptedKey, renewAt };
    try {
      const current = openKey(config, userId, itemId, encryptedKey);
      const key = await renewKey(config, userId, current);
      await prisma.windowsPurchase.updateMany({ where, data: storedKey(config, userId, itemId, key) });
    } catch {
      const expired = keyExpiresAt && keyExpiresAt.getTime() <= Date.now();
      await prisma.windowsPurchase.updateMany({ where, data: expired
        ? { encryptedKey: null, renewAt: null, keyExpiresAt: null, nextCheck: null }
        : { renewAt: new Date(Date.now() + hour) } });
      console.warn("Microsoft Store key renewal failed");
    }
  }
}

export function startWindowsKeyRenewal() {
  if (!windowsConfig()) return;
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try { await renewWindowsKeys(); }
    catch { console.warn("Microsoft Store key renewal unavailable"); }
    finally { running = false; }
  };
  void run();
  setInterval(run, 15 * 60000).unref();
}
