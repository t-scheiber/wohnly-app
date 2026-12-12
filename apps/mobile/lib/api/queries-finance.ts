import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { ExpenseCredit, ExpenseSplitDefault } from "@wohnly/shared";
import { resolveActiveEncryptionKey, resolveEncryptionKey } from "@/lib/crypto/active-household";
import { decryptExpense, encryptExpense } from "@/lib/crypto/encrypt-service";
import { api, apiDelete, apiPatch, apiPost } from "./client";

/**
 * Refunds, bottle deposits and the household default split.
 * Credit titles and notes are end-to-end encrypted the same way as expense
 * titles; amounts stay readable so the server can work out balances.
 */

/** Everything a credit changes: balances, settle-up, totals and analytics. */
function invalidateFinance(qc: QueryClient) {
  for (const key of ["expense-credits", "expenses", "settle-up", "balances", "expense-analytics", "refundable"]) {
    qc.invalidateQueries({ queryKey: [key] });
  }
}

async function encryptText(data: { title?: unknown; description?: unknown }) {
  if (typeof data.title !== "string") return {};
  const { key, epoch } = await resolveActiveEncryptionKey();
  return encryptExpense({ title: data.title, description: (data.description as string | null | undefined) ?? null }, key, epoch);
}

export function useExpenseCredits() {
  return useQuery({
    queryKey: ["expense-credits"],
    queryFn: async () => {
      const res = await api<{ credits: ExpenseCredit[] }>("/api/finance/credits");
      const credits = await Promise.all(
        res.credits.map(async (c) => {
          const key = c.encrypted ? await resolveEncryptionKey(c.encryptionEpoch ?? 1) : null;
          return key ? decryptExpense(c, key) : c;
        }),
      );
      return { credits };
    },
  });
}

export interface RefundableInfo {
  expenseId: string;
  currency: string;
  refundable: string;
  perMember: { memberId: string; amount: string }[];
  credits: ExpenseCredit[];
}

export function useRefundable(expenseId: string | null | undefined) {
  return useQuery({
    queryKey: ["refundable", expenseId],
    enabled: !!expenseId,
    queryFn: async () => {
      const res = await api<RefundableInfo>(`/api/finance/refundable/${expenseId}`);
      const credits = await Promise.all(
        res.credits.map(async (c) => {
          const key = c.encrypted ? await resolveEncryptionKey(c.encryptionEpoch ?? 1) : null;
          return key ? decryptExpense(c, key) : c;
        }),
      );
      return { ...res, credits };
    },
  });
}

export type RefundInput = {
  expenseId: string;
  amount: number;
  title: string;
  description?: string | null;
  date?: string;
  receivedById?: string;
  mode: "proportional" | "member" | "custom";
  memberId?: string;
  splits?: { memberId: string; amount: number }[];
  clientRequestId: string;
};

export function useCreateRefund() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data: RefundInput) => apiPost("/api/finance/credits/refund", { ...data, ...(await encryptText(data)) }),
    onSuccess: () => invalidateFinance(qc),
  });
}

export type DepositInput = {
  amount: number;
  currency: string;
  title: string;
  description?: string | null;
  date?: string;
  category?: string | null;
  receivedById?: string;
  participantIds?: string[];
  clientRequestId: string;
};

export function useCreateDeposit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data: DepositInput) => apiPost("/api/finance/credits/deposit", { ...data, ...(await encryptText(data)) }),
    onSuccess: () => invalidateFinance(qc),
  });
}

export function useUpdateCredit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...data }: Record<string, unknown> & { id: string }) =>
      apiPatch(`/api/finance/credits/${id}`, { ...data, ...(await encryptText(data)) }),
    onSuccess: () => invalidateFinance(qc),
  });
}

export function useDeleteCredit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiDelete(`/api/finance/credits/${id}`),
    onSuccess: () => invalidateFinance(qc),
  });
}

export function useSplitDefault() {
  return useQuery({
    queryKey: ["split-default"],
    queryFn: () => api<{ splitDefault: ExpenseSplitDefault | null }>("/api/finance/split-default"),
  });
}

export function useSaveSplitDefault() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: ExpenseSplitDefault) => api("/api/finance/split-default", { method: "PUT", body: JSON.stringify(data) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["split-default"] }),
  });
}

export function useClearSplitDefault() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiDelete("/api/finance/split-default"),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["split-default"] }),
  });
}
