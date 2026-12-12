/**
 * Hooks for chore planning: upcoming workload, one-time swaps, completion with
 * the "last spare" answer and the encrypted restock photo.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Chore, ChoreSwap, ChoreWorkload } from "@wohnly/shared";
import { resolveActiveEncryptionKey, resolveEncryptionKey } from "@/lib/crypto/active-household";
import { decryptAttachment, encryptAttachment } from "@/lib/crypto/encrypt-service";
import { newRequestId } from "@/lib/crypto/chore-restock";
import { api, apiDelete, apiPost } from "./client";

const PLANNING_KEYS = [["chores"], ["chore-workload"], ["chore-swaps"]] as const;

function invalidatePlanning(qc: ReturnType<typeof useQueryClient>) {
  for (const queryKey of PLANNING_KEYS) void qc.invalidateQueries({ queryKey: [...queryKey] });
}

/** Client errors (4xx) are answers, not network trouble; only retry the rest. */
function retryTransient(failureCount: number, error: unknown) {
  const status = (error as { status?: number })?.status;
  if (typeof status === "number" && status >= 400 && status < 500) return false;
  return failureCount < 3;
}

export function useChoreWorkload(days: 7 | 14 = 7) {
  return useQuery({
    queryKey: ["chore-workload", days],
    queryFn: () => api<ChoreWorkload>(`/api/chores/workload?days=${days}`),
  });
}

export function useChoreSwaps() {
  return useQuery({
    queryKey: ["chore-swaps"],
    queryFn: () => api<{ swaps: ChoreSwap[]; myMemberId: string }>("/api/chores/swaps"),
  });
}

export type SwapRequest = {
  choreId: string;
  date: string;
  fromMemberId: string;
  toMemberId: string;
  returnChoreId?: string | null;
  returnDate?: string | null;
};

export function useRequestChoreSwap() {
  const qc = useQueryClient();
  return useMutation({
    // The API returns the existing request on a retry, so this is safe to repeat.
    mutationFn: (body: SwapRequest) => apiPost<{ swap: ChoreSwap; duplicate: boolean }>("/api/chores/swaps", body),
    retry: retryTransient,
    onSettled: () => invalidatePlanning(qc),
  });
}

export function useRespondChoreSwap() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ swapId, accept }: { swapId: string; accept: boolean }) =>
      apiPost<{ swap: ChoreSwap }>(`/api/chores/swaps/${swapId}/respond`, { accept }),
    retry: retryTransient,
    onSettled: () => invalidatePlanning(qc),
  });
}

export function useCancelChoreSwap() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (swapId: string) => apiPost<{ swap: ChoreSwap }>(`/api/chores/swaps/${swapId}/cancel`, {}),
    retry: retryTransient,
    onSettled: () => invalidatePlanning(qc),
  });
}

export type RestockOutcome =
  | { status: "added"; itemId: string }
  | { status: "already_listed"; itemId?: string }
  | { status: "not_configured" }
  | { status: "not_requested" };

/**
 * Marks a chore done once. The request ID is created per tap and reused by
 * every retry, so a flaky connection never logs the chore or the shopping
 * item twice.
 */
export function useCompleteChoreOnce() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ choreId, requestId, lastSpare }: { choreId: string; requestId: string; lastSpare?: boolean }) =>
      apiPost<{ chore: Chore; restock: RestockOutcome; duplicate: boolean }>(`/api/chores/${choreId}/complete`, {
        requestId,
        ...(lastSpare !== undefined && { lastSpare }),
      }),
    retry: retryTransient,
    onMutate: async ({ choreId }) => {
      await qc.cancelQueries({ queryKey: ["chores"] });
      const prev = qc.getQueryData<{ chores: Chore[] }>(["chores"]);
      qc.setQueryData<{ chores: Chore[] }>(["chores"], (old) =>
        old ? { ...old, chores: old.chores.map((c) => (c.id === choreId ? { ...c, lastDone: new Date() } : c)) } : old,
      );
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) qc.setQueryData(["chores"], ctx.prev);
    },
    onSettled: (data) => {
      invalidatePlanning(qc);
      void qc.invalidateQueries({ queryKey: ["chore-analytics"] });
      void qc.invalidateQueries({ queryKey: ["leaderboard"] });
      if (data?.restock.status === "added") void qc.invalidateQueries({ queryKey: ["shopping"] });
    },
  });
}

export { newRequestId };

/** Decrypted restock photo as a data URI, or null when the chore has none. */
export function useChoreRestockImage(choreId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ["chore-restock-image", choreId],
    enabled: !!choreId && enabled,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const res = await api<{ image: { content: string; mimeType: string; nonce: string; encryptionEpoch: number } }>(
        `/api/chores/${choreId}/restock-image`,
      );
      const key = await resolveEncryptionKey(res.image.encryptionEpoch ?? 1);
      const plain = await decryptAttachment({ content: res.image.content, encrypted: true, nonce: res.image.nonce }, key);
      return `data:${res.image.mimeType};base64,${plain.content}`;
    },
  });
}

export function useSaveChoreRestockImage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ choreId, base64, mimeType }: { choreId: string; base64: string; mimeType: "image/jpeg" }) => {
      const { key, epoch } = await resolveActiveEncryptionKey();
      const enc = await encryptAttachment(base64, key, epoch);
      return api(`/api/chores/${choreId}/restock-image`, {
        method: "PUT",
        body: JSON.stringify({ content: enc.content, nonce: enc.nonce, encrypted: true, encryptionEpoch: epoch, mimeType }),
      });
    },
    retry: retryTransient,
    onSuccess: (_d, { choreId }) => {
      void qc.invalidateQueries({ queryKey: ["chore-restock-image", choreId] });
      void qc.invalidateQueries({ queryKey: ["chores"] });
    },
  });
}

export function useDeleteChoreRestockImage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (choreId: string) => apiDelete(`/api/chores/${choreId}/restock-image`),
    retry: retryTransient,
    onSuccess: (_d, choreId) => {
      qc.removeQueries({ queryKey: ["chore-restock-image", choreId] });
      void qc.invalidateQueries({ queryKey: ["chores"] });
    },
  });
}
