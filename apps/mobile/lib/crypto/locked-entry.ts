/**
 * An entry this device can't open yet, because it was written with a version of
 * the household key that hasn't reached it. The rest of the list still opens,
 * and saving over the entry is refused so its real text isn't lost.
 */
import i18n from "@/i18n";

const locked = new Set<string>();

type LockableEntry = { id: string; title?: unknown; name?: unknown; content?: unknown };

/** The entry with a short note where its text would be. */
export function lockEntry<T extends LockableEntry>(entry: T): T {
  locked.add(entry.id);
  const label = i18n.t("access.lockedEntry");
  // Only one of these holds the cipher. The server keeps the other fields empty.
  if (entry.content !== undefined) return { ...entry, type: "note", content: label };
  return entry.title !== undefined ? { ...entry, title: label } : { ...entry, name: label };
}

/** For an entry that opens itself but has a locked part, such as a line item. */
export function markEntryLocked(id: string): void {
  locked.add(id);
}

export function isEntryLocked(id: string): boolean {
  return locked.has(id);
}

export function unlockEntry(id: string): void {
  locked.delete(id);
}

/** Call before saving new text over an existing entry. */
export function assertEntryReadable(id: string): void {
  if (locked.has(id)) throw new LockedEntryError();
}

/** isKeyMissing() matches the name, so every form shows the message. */
class LockedEntryError extends Error {
  constructor() {
    super(i18n.t("access.errors.lockedEntry"));
    this.name = "LockedEntryEncryptionKeyMissingError";
  }
}
