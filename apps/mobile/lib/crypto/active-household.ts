/**
 * Module-level state for the active household ID + its current key epoch.
 *
 * Set from the signed-in app shell when household data loads.
 * Read from queryFn to get the encryption key without hooks. Mutations use
 * `resolveActiveEncryptionKey()` so cold-start hydration can complete first.
 */
import {
  getCachedHouseholdKey,
  loadHouseholdKeyFromStorage,
} from "./household-key-cache";
import { fetchAndCacheKeyVersion } from "./e2ee-setup";
import { api } from "@/lib/api/client";
import { deviceNotLinkedMessage } from "./not-linked-message";
import { lockEntry, unlockEntry } from "./locked-entry";

let _householdId: string | null = null;
let _currentEpoch: number = 1;
let _currentEpochReady = false;

// A device without the key fails for every row of every list. One request per
// key version answers them all, and the answer holds for a few seconds.
const MISS_MS = 5_000;
const _lookups = new Map<string, Promise<boolean>>();
const _misses = new Map<string, number>();

function lookUpKey(householdId: string, epoch: number): Promise<boolean> {
  const slot = `${householdId}:${epoch}`;
  const running = _lookups.get(slot);
  if (running) return running;
  if (Date.now() - (_misses.get(slot) ?? 0) < MISS_MS) return Promise.resolve(false);
  const promise = fetchAndCacheKeyVersion(householdId, epoch)
    .then((found) => {
      if (found) _misses.delete(slot);
      else _misses.set(slot, Date.now());
      return found;
    })
    .finally(() => { _lookups.delete(slot); });
  _lookups.set(slot, promise);
  return promise;
}

export function setActiveHouseholdId(id: string | null) {
  if (id !== _householdId) { _misses.clear(); _currentEpochReady = false; _currentEpoch = 1; }
  _householdId = id;
}

export function getActiveHouseholdId(): string | null {
  return _householdId;
}

/**
 * Track the household's current key epoch. Updated when `/api/households/:id/key-state`
 * resolves. Defaults to 1 so creators who haven't rotated can write without a round-trip.
 */
export function setActiveKeyEpoch(epoch: number): void {
  if (Number.isInteger(epoch) && epoch >= 1) {
    _currentEpoch = epoch;
    _currentEpochReady = true;
  }
}

export function getActiveKeyEpoch(): number {
  return _currentEpoch;
}

/**
 * Get the encryption key at a specific epoch (or the active epoch if omitted).
 * Returns null if no key is cached — callers must handle gracefully.
 */
export function getEncryptionKey(epoch: number = _currentEpoch): Uint8Array | null {
  if (!_householdId) return null;
  return getCachedHouseholdKey(_householdId, epoch);
}

/**
 * Get the encryption key or throw. Use in mutations that MUST encrypt before sending.
 */
export function requireEncryptionKey(epoch: number = _currentEpoch): Uint8Array {
  const hk = getEncryptionKey(epoch);
  if (!hk) {
    throw new EncryptionKeyMissingError();
  }
  return hk;
}

let _membership: Promise<string | null> | null = null;

/** The active household, looked up once if the app shell hasn't set it yet. */
async function ensureActiveHousehold(): Promise<string> {
  if (_householdId) return _householdId;
  _membership ??= api<{ members: { householdId: string }[] }>("/api/members/list")
    .then((membership) => membership.members[0]?.householdId ?? null)
    .finally(() => { _membership = null; });
  const householdId = await _membership;
  if (!householdId) throw new EncryptionKeyMissingError();
  if (!_householdId) setActiveHouseholdId(householdId);
  return householdId;
}

/**
 * Resolve the key for an encrypted write, including after a cold app start.
 *
 * The synchronous cache is intentionally only a fast path. On restart, the
 * key normally still exists in SecureStore/IndexedDB but has not been loaded
 * into memory yet. If storage does not contain it, try the device's envelope for
 * that key version before reporting that approval/distribution is incomplete.
 */
export async function resolveEncryptionKey(
  epoch: number = _currentEpoch,
): Promise<Uint8Array> {
  // Lists can load before the app shell has set the household.
  const householdId = await ensureActiveHousehold();

  const cached = getCachedHouseholdKey(householdId, epoch);
  if (cached) return cached;

  const persisted = await loadHouseholdKeyFromStorage(householdId, epoch);
  if (persisted) return persisted;

  await lookUpKey(householdId, epoch);
  const fetched = getCachedHouseholdKey(householdId, epoch);
  if (fetched) return fetched;

  throw new EncryptionKeyMissingError();
}

/**
 * Resolve the active household's current epoch and key as one atomic write
 * context. This prevents a restored deep link from briefly writing with the
 * default epoch before the app-level key-state query has completed.
 */
export async function resolveActiveEncryptionKey(): Promise<{
  key: Uint8Array;
  epoch: number;
}> {
  const householdId = await ensureActiveHousehold();

  if (!_currentEpochReady) {
    const state = await api<{ currentEpoch: number }>(
      `/api/households/${householdId}/key-state`,
    );
    setActiveKeyEpoch(state.currentEpoch);
  }

  const epoch = _currentEpoch;
  const key = await resolveEncryptionKey(epoch);
  return { key, epoch };
}

/**
 * Decrypt an entry with the key version it was written with. A device that
 * holds the current key but not that version gets the entry marked as locked. A
 * device without the current key isn't linked, and that still throws.
 */
export async function openEntry<T extends { id: string; encrypted?: boolean | null; encryptionEpoch?: number | null }>(
  entry: T,
  decrypt: (entry: T, key: Uint8Array) => Promise<T>,
): Promise<T> {
  if (!entry.encrypted) return entry;
  let key: Uint8Array;
  try {
    key = await resolveEncryptionKey(entry.encryptionEpoch ?? 1);
  } catch (error) {
    if (!(error instanceof EncryptionKeyMissingError)) throw error;
    const { epoch } = await resolveActiveEncryptionKey();
    if (epoch === (entry.encryptionEpoch ?? 1)) throw error;
    return lockEntry(entry);
  }
  unlockEntry(entry.id);
  return decrypt(entry, key);
}

export class EncryptionKeyMissingError extends Error {
  constructor() {
    super(deviceNotLinkedMessage());
    this.name = "EncryptionKeyMissingError";
  }
}
