import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { authClient } from "@/lib/auth/client";
import { getDeviceKeys } from "@/lib/crypto/device-storage";
import { fetchAndCacheHouseholdKey } from "@/lib/crypto/e2ee-setup";
import { forgetHouseholdKey, loadHouseholdKeyFromStorage } from "@/lib/crypto/household-key-cache";
import { forgetPersonalKeys } from "@/lib/crypto/personal-key-cache";

const RECHECK_MS = 10_000;

/**
 * Whether this device can open the household.
 * - ready: it holds the current key
 * - syncing: it was approved, and another device still has to send the key
 * - unlinked: nobody has approved it, or it was removed
 */
export type DeviceLink = "ready" | "syncing" | "unlinked";

async function readDeviceLink(householdId: string, userId: string): Promise<DeviceLink> {
  const [state, device] = await Promise.all([
    api<{
      currentEpoch: number;
      missingAtEpoch: { deviceId: string }[];
      revokedDeviceIds?: string[];
    }>(`/api/households/${householdId}/key-state`),
    getDeviceKeys(),
  ]);
  if (device?.deviceId && state.revokedDeviceIds?.includes(device.deviceId)) {
    await Promise.all([forgetHouseholdKey(householdId), forgetPersonalKeys(userId)]);
    return "unlinked";
  }
  if (await loadHouseholdKeyFromStorage(householdId, state.currentEpoch)) return "ready";
  if (await fetchAndCacheHouseholdKey(householdId)) return "ready";
  return state.missingAtEpoch.some((m) => m.deviceId === device?.deviceId) ? "syncing" : "unlinked";
}

export function useDeviceLink(householdId: string | undefined) {
  const qc = useQueryClient();
  const { data: session } = authClient.useSession();
  const userId = session?.user?.id;
  const query = useQuery({
    queryKey: ["device-link", householdId],
    enabled: !!householdId && !!userId,
    queryFn: () => readDeviceLink(householdId!, userId!),
    refetchInterval: (q) => (q.state.data === "ready" ? false : RECHECK_MS),
  });

  // Everything loaded before the key arrived is still encrypted.
  const wasMissing = useRef(false);
  useEffect(() => {
    if (query.data === "ready" && wasMissing.current) {
      wasMissing.current = false;
      void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "device-link" });
    } else if (query.data && query.data !== "ready") {
      wasMissing.current = true;
    }
  }, [query.data, qc]);

  return query;
}
