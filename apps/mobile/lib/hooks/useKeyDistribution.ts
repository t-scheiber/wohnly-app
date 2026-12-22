/**
 * Heal-forward key distribution.
 *
 * First this device fetches every key version it was given, so older entries
 * stay readable. Then it passes on what other approved devices lack.
 *
 * When /key-state reports devices in this household missing a key version
 * AND we hold that version, seal the key to each missing device and upload.
 * The server upload endpoint is idempotent on (householdId, deviceId, keyEpoch)
 * so racing distributors are harmless — first writer wins.
 *
 * Election: no explicit election — the idempotency handles concurrent writers.
 * A small jitter on the first attempt avoids thundering-herd.
 *
 * Retry: single-pass per snapshot of missing keys. Rely on React Query
 * invalidations from SSE to retrigger when state changes.
 */
import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useKeyState as useKeyStateServer,
  useUploadEnvelope,
} from "@/lib/api/queries";
import { setActiveHouseholdId, setActiveKeyEpoch } from "@/lib/crypto/active-household";
import {
  getCachedHouseholdKey,
  loadHouseholdKeyFromStorage,
} from "@/lib/crypto/household-key-cache";
import { fetchAndCacheHouseholdKey, fetchOlderKeyVersions, sealHKToDevice } from "@/lib/crypto/e2ee-setup";
import { api } from "@/lib/api/client";
import { useHousehold } from "@/lib/hooks/useHousehold";

const INITIAL_JITTER_MS = 800;

export function useKeyDistribution(): void {
  const { data: household } = useHousehold();
  const householdId = household?.householdId ?? null;
  const keyState = useKeyStateServer(householdId ?? undefined);
  const upload = useUploadEnvelope();
  const qc = useQueryClient();
  const runSignatureRef = useRef<string>("");
  const currentEpoch = keyState.data?.currentEpoch;
  const missingSignature = JSON.stringify([
    ...(keyState.data?.missingAtEpoch ?? []),
    ...(keyState.data?.missingOlderKeys ?? []),
  ]);
  const heldSignature = JSON.stringify(keyState.data?.myEpochs ?? []);

  // Keep active-household module in sync so mutations can resolve the current key.
  useEffect(() => {
    setActiveHouseholdId(householdId);
    if (currentEpoch) {
      setActiveKeyEpoch(currentEpoch);
    }
    if (!householdId) runSignatureRef.current = "";
  }, [householdId, currentEpoch]);

  useEffect(() => {
    if (!householdId || !currentEpoch) return;
    const missingKeys: { deviceId: string; epoch: number }[] =
      JSON.parse(missingSignature);

    // Build a stable signature so we only act once per distinct snapshot.
    const sig = `${householdId}:${currentEpoch}:${heldSignature}:${missingKeys.map((m) => `${m.deviceId}@${m.epoch}`).sort().join(",")}`;
    if (sig === runSignatureRef.current) return;
    runSignatureRef.current = sig;

    let cancelled = false;
    const run = async () => {
      // Random jitter so multiple holders don't all try at the same millisecond.
      await new Promise((r) => setTimeout(r, Math.random() * INITIAL_JITTER_MS));
      if (cancelled) return;

      // Resolve the HK at the current epoch. If we don't hold it, we can't heal.
      let hk = getCachedHouseholdKey(householdId, currentEpoch);
      const keyWasAlreadyInMemory = !!hk;
      if (!hk) hk = await loadHouseholdKeyFromStorage(householdId, currentEpoch);
      if (!hk) {
        // Try to pull our own envelope first — we might just not have unsealed yet.
        const fetched = await fetchAndCacheHouseholdKey(householdId);
        if (!fetched) return;
        hk = getCachedHouseholdKey(householdId, currentEpoch);
        if (!hk) return;
      }

      const gotOlderKeys = await fetchOlderKeyVersions(householdId, currentEpoch, JSON.parse(heldSignature));

      // Queries can race this cold-start hydration and temporarily return the
      // encrypted payload. Refetch active encrypted surfaces once the key is
      // available in memory.
      if ((!keyWasAlreadyInMemory || gotOlderKeys) && !cancelled) {
        const encryptedQueryRoots = new Set([
          "todos",
          "shopping",
          "chores",
          "events",
          "meals",
          "expenses",
          "expense-attachments",
          "expense-credits",
          "refundable",
          "subscriptions",
          "chore-restock-image",
        ]);
        await qc.invalidateQueries({
          predicate: (query) =>
            encryptedQueryRoots.has(String(query.queryKey[0])),
        });
      }

      for (const missing of missingKeys) {
        if (cancelled) return;
        const key = await loadHouseholdKeyFromStorage(householdId, missing.epoch);
        if (!key) continue; // Another device has this version, or nobody does.
        try {
          const target = await api<{ device: { id: string; publicKey: string } }>(
            `/api/households/${householdId}/devices/${missing.deviceId}/public-key`,
          );
          const sealedHK = await sealHKToDevice(key, target.device.publicKey);
          await upload.mutateAsync({
            householdId,
            deviceId: missing.deviceId,
            sealedHK,
            keyEpoch: missing.epoch,
          });
        } catch (err) {
          // Log but don't retry — the next /key-state snapshot will trigger us again.
          console.warn("[useKeyDistribution] heal failed for", missing.deviceId, err);
        }
      }
    };

    run().catch((err) => console.warn("[useKeyDistribution]", err));
    return () => {
      cancelled = true;
    };
  }, [householdId, currentEpoch, missingSignature, heldSignature, upload, qc]);
}
