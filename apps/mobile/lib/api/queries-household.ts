/**
 * Household-level hooks that queries.ts doesn't cover: the deletion request
 * flow (apps/api/src/routes/deletion.ts) and the local cleanup once a
 * household no longer exists.
 */
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { api, apiPost } from "./client";
import { setActiveHouseholdId } from "@/lib/crypto/active-household";
import { clearHouseholdKeys } from "@/lib/crypto/household-key-cache";
import type { DeletionRequestDto } from "@/lib/household/deletion";

export type DeletionStatus = {
  deletionRequest: DeletionRequestDto | null;
  /** The API answered "No household": it was deleted or the user left. */
  householdGone: boolean;
};

function isNoHouseholdError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const status = (err as Error & { status?: number }).status;
  return status === 400 && err.message === "No household";
}

export function useDeletionStatus(options?: { enabled?: boolean }) {
  return useQuery<DeletionStatus>({
    queryKey: ["deletion-status"],
    enabled: options?.enabled ?? true,
    queryFn: async () => {
      try {
        const res = await api<{ deletionRequest: DeletionRequestDto | null }>(
          "/api/deletion/status",
        );
        return { deletionRequest: res.deletionRequest, householdGone: false };
      } catch (err) {
        if (isNoHouseholdError(err)) return { deletionRequest: null, householdGone: true };
        throw err;
      }
    },
    // Poll while a request is open so every member sees votes land and the
    // last approval removes the household without a manual refresh.
    refetchInterval: (query) => (query.state.data?.deletionRequest ? 15_000 : false),
  });
}

type DeletionResult = { success: boolean; status?: "completed" | "pending" | "cancelled" };

export function useRequestHouseholdDeletion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiPost<DeletionResult>("/api/deletion/initiate", {}),
    onSettled: () => qc.invalidateQueries({ queryKey: ["deletion-status"] }),
  });
}

export function useVoteHouseholdDeletion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: { deletionRequestId: string; approve: boolean }) =>
      apiPost<DeletionResult>("/api/deletion/vote", data),
    onSettled: () => qc.invalidateQueries({ queryKey: ["deletion-status"] }),
  });
}

export function useCancelHouseholdDeletion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiPost<{ success: boolean }>("/api/deletion/cancel", {}),
    onSettled: () => qc.invalidateQueries({ queryKey: ["deletion-status"] }),
  });
}

// Queries that belong to the user or the app, not to a household.
const USER_SCOPED_KEYS = new Set(["preferences", "entitlements", "household", "members"]);

/**
 * Drops everything tied to a household that no longer exists: the active id,
 * its cached keys and cached household data. Mounted screens keep their
 * queries; the household query refetch then swaps the dashboard to onboarding.
 */
export async function clearDeletedHouseholdState(qc: QueryClient): Promise<void> {
  setActiveHouseholdId(null);
  clearHouseholdKeys();
  qc.removeQueries({
    type: "inactive",
    predicate: (q) => !USER_SCOPED_KEYS.has(String(q.queryKey[0])),
  });
  await Promise.all([
    qc.invalidateQueries({ queryKey: ["household"] }),
    qc.invalidateQueries({ queryKey: ["members"] }),
    qc.invalidateQueries({ queryKey: ["deletion-status"] }),
  ]);
}
