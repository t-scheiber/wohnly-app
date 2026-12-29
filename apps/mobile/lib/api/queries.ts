import {
    resolveEncryptionKey,
    resolveActiveEncryptionKey,
} from "@/lib/crypto/active-household";
import { resolvePersonalEncryptionKey } from "@/lib/crypto/personal-key";
import {
    decryptAttachment,
    decryptChore,
    decryptEvent,
    decryptExpense,
    decryptMealPlan,
    decryptShoppingItem,
    decryptSubscription,
    decryptTodo,
    encryptAttachment,
    encryptChore,
    encryptEvent,
    encryptExpense,
    encryptMealPlan,
    encryptShoppingItem,
    encryptSubscription,
    encryptTodo,
} from "@/lib/crypto/encrypt-service";
import { decryptRestock, encryptRestock } from "@/lib/crypto/chore-restock";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
    Chore,
    Event,
    Expense,
    ExpenseAttachment,
    HouseholdInvitation,
    HouseholdMember,
    MealPlan,
    MemberBalance,
    ShoppingItem,
    Subscription,
    Todo,
    UserEntitlements,
    UserPreferences
} from "@wohnly/shared";
import { api, apiDelete, apiPatch, apiPost } from "./client";

async function encryptLineItems(data: Record<string, unknown>, key: Uint8Array, epoch: number) {
  if (!Array.isArray(data.lineItems)) return {};
  const lineItems = await Promise.all(data.lineItems.map(async item => {
    const encrypted = await encryptTodo({ title: item.name }, key, epoch);
    return { ...item, name: encrypted.title, encrypted: true, nonce: encrypted.nonce, encryptionEpoch: epoch };
  }));
  return { lineItems };
}

// ── Household & Members ──

export function useHouseholdMembers() {
  return useQuery({
    queryKey: ["members"],
    queryFn: () =>
      api<{
        members: (HouseholdMember & {
          nickname: string | null;
          isCurrentUser: boolean;
        })[];
        currentUserId: string;
      }>("/api/members/list"),
  });
}

export function useMemberBalances() {
  return useQuery({
    queryKey: ["balances"],
    queryFn: () =>
      api<{
        householdId: string;
        householdName: string;
        /** Missing from API versions before 1.5.0's follow-up release. */
        baseCurrency?: string;
        members: MemberBalance[];
      }>("/api/members/balances"),
  });
}

export function useSetNickname() {
  const qc = useQueryClient();
  return useMutation({
    meta: { reportFailure: true },
    mutationFn: (data: { memberId: string; nickname: string }) =>
      apiPatch("/api/members/nickname", data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["members"] });
    },
  });
}

// ── Devices ──
// Legacy /api/devices/* hooks removed in Task 22. Device listing for the
// Access screen uses useHouseholdDevicesNew (household-scoped) and
// useRemoveHouseholdDevice below; approval flows go through AccessRequests.

// ── Todos ──

export function useTodos() {
  return useQuery({
    queryKey: ["todos"],
    queryFn: async () => {
      type TodoPage = { todos: Todo[]; pagination: { pages: number } };
      const res = await api<TodoPage>("/api/todos?limit=50");
      for (let page = 2; page <= res.pagination.pages; page++) {
        const next = await api<TodoPage>(`/api/todos?limit=50&page=${page}`);
        res.todos.push(...next.todos);
      }
      res.todos = [...new Map(res.todos.map(todo => [todo.id, todo])).values()];
      const todos = await Promise.all(
        res.todos.map(async (t) => {
          const hk = (t.encrypted ? await resolveEncryptionKey(t.encryptionEpoch ?? 1) : null);
          return hk ? decryptTodo(t, hk) : t;
        }),
      );
      return { ...res, todos };
    },
  });
}

export function usePersonalTodos() {
  return useQuery({
    queryKey: ["personal-todos"],
    queryFn: async () => {
      const res = await api<{ todos: Todo[] }>("/api/personal-todos");
      const { key, epoch } = await resolvePersonalEncryptionKey();
      const todos = await Promise.all(
        res.todos.map((todo) =>
          todo.encrypted ? decryptTodo(todo, key) : todo,
        ),
      );
      const legacyTodos = res.todos.filter((todo) => !todo.encrypted);
      await Promise.allSettled(
        legacyTodos.map(async (todo) => {
          const encrypted = await encryptTodo(todo, key, epoch);
          await apiPatch(`/api/personal-todos/${todo.id}`, encrypted);
        }),
      );
      return { ...res, todos };
    },
  });
}

export function useToggleTodo() {
  const qc = useQueryClient();
  return useMutation({
    meta: { reportFailure: true },
    mutationFn: (todo: Todo & { isPersonal?: boolean }) => {
      const base = todo.isPersonal ? "/api/personal-todos" : "/api/todos";
      return apiPatch(`${base}/${todo.id}`, { completed: !todo.completed });
    },
    onMutate: async (todo) => {
      const key = todo.isPersonal ? "personal-todos" : "todos";
      await qc.cancelQueries({ queryKey: [key] });
      const prev = qc.getQueryData<{ todos: Todo[] }>([key]);
      qc.setQueryData<{ todos: Todo[] }>([key], (old) =>
        old
          ? {
              ...old,
              todos: old.todos.map((t) =>
                t.id === todo.id ? { ...t, completed: !t.completed } : t,
              ),
            }
          : old,
      );
      return { prev, key };
    },
    onError: (_err, _todo, ctx) => {
      if (ctx?.prev) qc.setQueryData([ctx.key], ctx.prev);
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["todos"] });
      qc.invalidateQueries({ queryKey: ["personal-todos"] });
    },
  });
}

export function useCreateTodo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data: {
      title: string;
      description?: string;
      dueDate?: string;
      assigneeIds?: string[];
      isPersonal?: boolean;
    }) => {
      const { isPersonal, ...body } = data;
      if (isPersonal) {
        const { key, epoch } = await resolvePersonalEncryptionKey();
        const encrypted = await encryptTodo(body, key, epoch);
        return apiPost("/api/personal-todos", { ...body, ...encrypted });
      }
      const { key: hk, epoch } = await resolveActiveEncryptionKey();
      const enc = await encryptTodo(body, hk, epoch);
      return apiPost("/api/todos", { ...body, ...enc });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["todos"] });
      qc.invalidateQueries({ queryKey: ["personal-todos"] });
    },
  });
}

export function useDeleteTodo() {
  const qc = useQueryClient();
  return useMutation({
    meta: { reportFailure: true },
    mutationFn: ({ id, isPersonal }: { id: string; isPersonal?: boolean }) =>
      apiDelete(isPersonal ? `/api/personal-todos/${id}` : `/api/todos/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["todos"] });
      qc.invalidateQueries({ queryKey: ["personal-todos"] });
    },
  });
}

export function useUpdateTodo() {
  const qc = useQueryClient();
  return useMutation({
    meta: { reportFailure: true },
    mutationFn: async ({
      id,
      isPersonal,
      ...data
    }: {
      id: string;
      isPersonal?: boolean;
      title?: string;
      description?: string;
      dueDate?: string | null;
      assigneeIds?: string[];
    }) => {
      if (isPersonal) {
        if (data.title) {
          const { key, epoch } = await resolvePersonalEncryptionKey();
          const encrypted = await encryptTodo(
            data as { title: string; description?: string },
            key,
            epoch,
          );
          return apiPatch(`/api/personal-todos/${id}`, {
            ...data,
            ...encrypted,
          });
        }
        return apiPatch(`/api/personal-todos/${id}`, data);
      }
      const { key: hk, epoch } = await resolveActiveEncryptionKey();
      if (data.title) {
        const enc = await encryptTodo(
          data as { title: string; description?: string },
          hk,
          epoch,
        );
        return apiPatch(`/api/todos/${id}`, { ...data, ...enc });
      }
      return apiPatch(`/api/todos/${id}`, data);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["todos"] });
      qc.invalidateQueries({ queryKey: ["personal-todos"] });
    },
  });
}

export function useClearCompletedTodos() {
  const qc = useQueryClient();
  return useMutation({
    meta: { reportFailure: true },
    mutationFn: async ({
      ids,
      isPersonal,
    }: {
      ids: string[];
      isPersonal?: boolean;
    }) => {
      await Promise.all(
        ids.map((id) =>
          apiDelete(
            isPersonal ? `/api/personal-todos/${id}` : `/api/todos/${id}`,
          ),
        ),
      );
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["todos"] });
      qc.invalidateQueries({ queryKey: ["personal-todos"] });
    },
  });
}

// ── Shopping ──

export function useShoppingList() {
  return useQuery({
    queryKey: ["shopping"],
    queryFn: async () => {
      const res = await api<{ items: ShoppingItem[] }>("/api/shopping");
      const items = await Promise.all(
        res.items.map(async (i) => {
          const hk = (i.encrypted ? await resolveEncryptionKey(i.encryptionEpoch ?? 1) : null);
          return hk ? decryptShoppingItem(i, hk) : i;
        }),
      );
      return { ...res, items };
    },
  });
}

export function usePersonalShoppingList() {
  return useQuery({
    queryKey: ["personal-shopping"],
    queryFn: async () => {
      const res = await api<{ items: ShoppingItem[] }>(
        "/api/shopping?personal=true",
      );
      const { key, epoch } = await resolvePersonalEncryptionKey();
      const items = await Promise.all(
        res.items.map((item) =>
          item.encrypted ? decryptShoppingItem(item, key) : item,
        ),
      );

      // One-time lazy migration for personal items created before per-user
      // encryption existed. Failures remain eligible on the next refetch.
      const legacyItems = res.items.filter((item) => !item.encrypted);
      await Promise.allSettled(
        legacyItems.map(async (item) => {
          const encrypted = await encryptShoppingItem(item, key, epoch);
          await apiPatch(`/api/shopping/${item.id}`, {
            isPersonal: true,
            ...encrypted,
          });
        }),
      );
      return { ...res, items };
    },
  });
}

export function useToggleShoppingItem() {
  const qc = useQueryClient();
  return useMutation({
    meta: { reportFailure: true },
    mutationFn: (item: ShoppingItem) =>
      apiPatch(`/api/shopping/${item.id}`, { checked: !item.checked }),
    onMutate: async (item) => {
      await qc.cancelQueries({ queryKey: ["shopping"] });
      await qc.cancelQueries({ queryKey: ["personal-shopping"] });
      const prev = qc.getQueryData<{ items: ShoppingItem[] }>(["shopping"]);
      const prevPersonal = qc.getQueryData<{ items: ShoppingItem[] }>([
        "personal-shopping",
      ]);
      const updater = (old: { items: ShoppingItem[] } | undefined) =>
        old
          ? {
              ...old,
              items: old.items.map((i) =>
                i.id === item.id ? { ...i, checked: !i.checked } : i,
              ),
            }
          : old;
      qc.setQueryData<{ items: ShoppingItem[] }>(["shopping"], updater);
      qc.setQueryData<{ items: ShoppingItem[] }>(
        ["personal-shopping"],
        updater,
      );
      return { prev, prevPersonal };
    },
    onError: (_err, _item, ctx) => {
      if (ctx?.prev) qc.setQueryData(["shopping"], ctx.prev);
      if (ctx?.prevPersonal)
        qc.setQueryData(["personal-shopping"], ctx.prevPersonal);
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["shopping"] });
      qc.invalidateQueries({ queryKey: ["personal-shopping"] });
    },
  });
}

export function useCreateShoppingItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data: {
      name: string;
      quantity?: string;
      isPersonal?: boolean;
    }) => {
      if (data.isPersonal) {
        const { key, epoch } = await resolvePersonalEncryptionKey();
        const encrypted = await encryptShoppingItem(data, key, epoch);
        return apiPost("/api/shopping", { ...data, ...encrypted });
      }
      const { key: hk, epoch } = await resolveActiveEncryptionKey();
      const enc = await encryptShoppingItem(data, hk, epoch);
      return apiPost("/api/shopping", { ...data, ...enc });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["shopping-suggestions"] });
      qc.invalidateQueries({ queryKey: ["shopping"] });
      qc.invalidateQueries({ queryKey: ["personal-shopping"] });
    },
  });
}

export function useDeleteShoppingItem() {
  const qc = useQueryClient();
  return useMutation({
    meta: { reportFailure: true },
    mutationFn: (id: string) => apiDelete(`/api/shopping/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["shopping"] });
      qc.invalidateQueries({ queryKey: ["personal-shopping"] });
    },
  });
}

export function useUpdateShoppingItem() {
  const qc = useQueryClient();
  return useMutation({
    meta: { reportFailure: true },
    mutationFn: async ({
      id,
      ...data
    }: {
      id: string;
      name?: string;
      quantity?: string;
      isPersonal?: boolean;
    }) => {
      if (data.isPersonal) {
        if (data.name) {
          const { key, epoch } = await resolvePersonalEncryptionKey();
          const encrypted = await encryptShoppingItem(
            data as { name: string; quantity?: string },
            key,
            epoch,
          );
          return apiPatch(`/api/shopping/${id}`, { ...data, ...encrypted });
        }
        return apiPatch(`/api/shopping/${id}`, data);
      }
      const { key: hk, epoch } = await resolveActiveEncryptionKey();
      if (data.name) {
        const enc = await encryptShoppingItem(
          data as { name: string; quantity?: string },
          hk,
          epoch,
        );
        return apiPatch(`/api/shopping/${id}`, { ...data, ...enc });
      }
      return apiPatch(`/api/shopping/${id}`, data);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["shopping"] });
      qc.invalidateQueries({ queryKey: ["personal-shopping"] });
    },
  });
}

export function useClearCheckedShopping() {
  const qc = useQueryClient();
  return useMutation({
    meta: { reportFailure: true },
    mutationFn: async (ids: string[]) => {
      await Promise.all(ids.map((id) => apiDelete(`/api/shopping/${id}`)));
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["shopping"] });
      qc.invalidateQueries({ queryKey: ["personal-shopping"] });
    },
  });
}

// ── Chores ──

export function useChores() {
  return useQuery({
    queryKey: ["chores"],
    queryFn: async () => {
      const res = await api<{ chores: Chore[] }>("/api/chores");
      const chores = await Promise.all(
        res.chores.map(async (c): Promise<Chore> => {
          const hk = (c.encrypted ? await resolveEncryptionKey(c.encryptionEpoch ?? 1) : null);
          const decrypted = hk ? await decryptChore(c, hk) : c;
          if (!decrypted.restockEncrypted) return decrypted;
          // The restock item can carry an older key epoch than the chore title.
          const rk = await resolveEncryptionKey(decrypted.restockEncryptionEpoch ?? 1).catch(() => null);
          return rk ? decryptRestock<Chore>(decrypted, rk) : { ...decrypted, restockName: null, restockQuantity: null };
        }),
      );
      return { ...res, chores };
    },
  });
}

/** Restock settings as the form edits them; the hook encrypts the item. */
type ChoreRestockInput = {
  restockEnabled?: boolean;
  restockName?: string | null;
  restockQuantity?: string | null;
};

async function withEncryptedRestock<T extends ChoreRestockInput>(data: T, key: Uint8Array, epoch: number) {
  if (data.restockName === undefined) return data;
  const restock = await encryptRestock(data.restockName, data.restockQuantity ?? null, key, epoch);
  return { ...data, ...restock };
}

export function useCreateChore() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data: {
      title: string;
      frequency: string;
      description?: string;
      dayOfWeek?: number;
      dayOfMonth?: number;
      rotate?: boolean;
      effortWeight?: number;
      assigneeIds?: string[];
    } & ChoreRestockInput) => {
      const { key: hk, epoch } = await resolveActiveEncryptionKey();
      const enc = await encryptChore(data, hk, epoch);
      const payload = await withEncryptedRestock(data, hk, epoch);
      return apiPost<{ success: boolean; chore: Chore }>("/api/chores", { ...payload, ...enc });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["chores"] }),
  });
}

export function useCompleteChore() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiPatch(`/api/chores/${id}`, { completed: true }),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: ["chores"] });
      const prev = qc.getQueryData<{ chores: Chore[] }>(["chores"]);
      qc.setQueryData<{ chores: Chore[] }>(
        ["chores"],
        (old: { chores: Chore[] } | undefined) =>
          old
            ? {
                ...old,
                chores: old.chores.map((c) =>
                  c.id === id ? { ...c, lastDone: new Date() } : c,
                ),
              }
            : old,
      );
      return { prev };
    },
    onError: (_err, _id, ctx) => {
      if (ctx?.prev) qc.setQueryData(["chores"], ctx.prev);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["chores"] }),
  });
}

export function useDeleteChore() {
  const qc = useQueryClient();
  return useMutation({
    meta: { reportFailure: true },
    mutationFn: (id: string) => apiDelete(`/api/chores/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["chores"] }),
  });
}

export function useUpdateChore() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      ...data
    }: {
      id: string;
      title?: string;
      description?: string;
      frequency?: string;
      dayOfWeek?: number;
      dayOfMonth?: number;
      rotate?: boolean;
      effortWeight?: number;
      assigneeIds?: string[];
    } & ChoreRestockInput) => {
      const { key: hk, epoch } = await resolveActiveEncryptionKey();
      const payload = await withEncryptedRestock(data, hk, epoch);
      if (data.title) {
        const enc = await encryptChore(
          data as { title: string; description?: string },
          hk,
          epoch,
        );
        return apiPatch(`/api/chores/${id}`, { ...payload, ...enc });
      }
      return apiPatch(`/api/chores/${id}`, payload);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["chores"] }),
  });
}

export function useChoreAnalytics(period: "week" | "month" | "all" = "month") {
  return useQuery({
    queryKey: ["chore-analytics", period],
    queryFn: () =>
      api<{
        members: {
          memberId: string;
          displayName: string;
          completions: number;
          effortPoints: number;
          percentage: number;
        }[];
        period: string;
        totalEffort: number;
      }>(`/api/chores/analytics?period=${period}`),
  });
}

export function useNudgeChore() {
  return useMutation({
    mutationFn: (choreId: string) =>
      apiPost(`/api/chores/${choreId}/nudge`, {}),
  });
}

export function useShoppingSuggestions() {
  return useQuery({
    queryKey: ["shopping-suggestions"],
    queryFn: () =>
      api<{ suggestions: { name: string; count: number }[] }>(
        "/api/shopping/suggestions",
      ),
  });
}

export function useBreakMode() {
  return useQuery({
    queryKey: ["break-mode"],
    queryFn: () =>
      api<{
        breakMode: {
          start: string;
          end: string | null;
          active: boolean;
        } | null;
      }>("/api/households/break-mode"),
  });
}

export function useSetBreakMode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: { start: string | null; end: string | null }) =>
      apiPatch("/api/households/break-mode", data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["break-mode"] });
      qc.invalidateQueries({ queryKey: ["chores"] });
    },
  });
}

// ── Leaderboard ──

export function useLeaderboard() {
  return useQuery({
    queryKey: ["leaderboard"],
    queryFn: () =>
      api<{
        leaderboard: {
          memberId: string;
          displayName: string;
          points: number;
          isCurrentUser: boolean;
        }[];
      }>("/api/members/leaderboard"),
  });
}

// ── Roles ──

export function useSetMemberRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ memberId, role }: { memberId: string; role: string }) =>
      apiPatch(`/api/members/${memberId}/role`, { role }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["members"] });
    },
  });
}

// ── Meals ──

export function useMealPlans(from?: string, to?: string) {
  const params = new URLSearchParams();
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  const query = params.toString();

  return useQuery({
    queryKey: ["meals", from, to],
    queryFn: async () => {
      const res = await api<{ meals: MealPlan[] }>(`/api/meals${query ? `?${query}` : ""}`);
      const meals = await Promise.all(
        res.meals.map(async (m) => {
          const hk = m.encrypted ? await resolveEncryptionKey(m.encryptionEpoch ?? 1) : null;
          return hk ? decryptMealPlan(m, hk) : m;
        }),
      );
      return { ...res, meals };
    },
  });
}

export type MealPlanInput = {
  title: string;
  date: string;
  mealType: string;
  recipe?: string | null;
  ingredients?: { name: string; quantity?: string }[] | null;
};

async function encryptMealInput(data: MealPlanInput) {
  const { key: hk, epoch } = await resolveActiveEncryptionKey();
  const enc = await encryptMealPlan(data, hk, epoch);
  return { date: data.date, mealType: data.mealType, ...enc };
}

export function useCreateMealPlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data: MealPlanInput) => apiPost("/api/meals", await encryptMealInput(data)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["meals"] }),
  });
}

export function useUpdateMealPlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...data }: MealPlanInput & { id: string }) =>
      apiPatch(`/api/meals/${id}`, await encryptMealInput(data)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["meals"] }),
  });
}

export function useDeleteMealPlan() {
  const qc = useQueryClient();
  return useMutation({
    meta: { reportFailure: true },
    mutationFn: (id: string) => apiDelete(`/api/meals/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["meals"] }),
  });
}

/**
 * Puts a meal's ingredients on the household shopping list. Encrypted meals
 * are handled on the device (the server can't read their ingredients), so
 * each item is created encrypted like any other shopping item.
 */
export function useAddMealToShopping() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (meal: Pick<MealPlan, "id" | "encrypted" | "ingredients">) => {
      if (!meal.encrypted) {
        return apiPost<{ addedCount: number }>(`/api/meals/${meal.id}/to-shopping`, {});
      }
      const ingredients = (meal.ingredients ?? []).filter((i) => i.name?.trim());
      const { key: hk, epoch } = await resolveActiveEncryptionKey();
      for (const ing of ingredients) {
        const quantity = [ing.quantity, ing.unit].filter(Boolean).join(" ") || undefined;
        const enc = await encryptShoppingItem({ name: ing.name, quantity }, hk, epoch);
        await apiPost("/api/shopping", { isPersonal: false, ...enc });
      }
      return { addedCount: ingredients.length };
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["shopping"] });
    },
  });
}

// ── Events ──

export function useEvents(startDate?: string, endDate?: string) {
  const params = new URLSearchParams();
  if (startDate) params.set("startDate", startDate);
  if (endDate) params.set("endDate", endDate);
  const query = params.toString();

  return useQuery({
    queryKey: ["events", startDate, endDate],
    queryFn: async () => {
      const res = await api<{ events: Event[] }>(
        `/api/events${query ? `?${query}` : ""}`,
      );
      const personalContext = res.events.some(
        (event) => event.visibility === "personal",
      )
        ? await resolvePersonalEncryptionKey()
        : null;
      const events = await Promise.all(
        res.events.map(async (e) => {
          if (e.visibility === "personal" && personalContext) {
            if (e.encrypted && e.encryptionScope === "personal") {
              return decryptEvent(e, personalContext.key);
            }

            // Personal events created before the per-user key used either the
            // household key or plaintext. Decrypt locally, then migrate them.
            const legacyKey = e.encrypted
              ? (e.encrypted ? await resolveEncryptionKey(e.encryptionEpoch ?? 1) : null)
              : null;
            if (e.encrypted && !legacyKey) return e;
            const decrypted = legacyKey
              ? await decryptEvent(e, legacyKey)
              : e;
            try {
              const encrypted = await encryptEvent(
                decrypted,
                personalContext.key,
                personalContext.epoch,
              );
              await apiPatch(`/api/events/${e.id}`, {
                ...encrypted,
                encryptionScope: "personal",
              });
            } catch {}
            return decrypted;
          }
          const hk = (e.encrypted ? await resolveEncryptionKey(e.encryptionEpoch ?? 1) : null);
          return hk ? decryptEvent(e, hk) : e;
        }),
      );
      return { ...res, events };
    },
  });
}

export function useCreateEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data: Record<string, unknown>) => {
      const { key: hk, epoch } =
        data.visibility === "personal"
          ? await resolvePersonalEncryptionKey()
          : await resolveActiveEncryptionKey();
      const enc = await encryptEvent(
        {
          title: data.title as string,
          description: data.description as string | null,
          location: data.location as string | null,
        },
        hk,
        epoch,
      );
      return apiPost("/api/events", {
        ...data,
        ...enc,
        encryptionScope:
          data.visibility === "personal" ? "personal" : "household",
      });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["events"] }),
  });
}

export function useDeleteEvent() {
  const qc = useQueryClient();
  return useMutation({
    meta: { reportFailure: true },
    mutationFn: (id: string) => apiDelete(`/api/events/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["events"] }),
  });
}

export function useUpdateEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      ...data
    }: Record<string, unknown> & { id: string }) => {
      const { key: hk, epoch } =
        data.visibility === "personal"
          ? await resolvePersonalEncryptionKey()
          : await resolveActiveEncryptionKey();
      if (data.title) {
        const enc = await encryptEvent(
          {
            title: data.title as string,
            description: data.description as string | null,
            location: data.location as string | null,
          },
          hk,
          epoch,
        );
        return apiPatch(`/api/events/${id}`, {
          ...data,
          ...enc,
          encryptionScope:
            data.visibility === "personal" ? "personal" : "household",
        });
      }
      return apiPatch(`/api/events/${id}`, data);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["events"] }),
  });
}

// ── Expenses ──

export function useExpenses() {
  return useQuery({
    queryKey: ["expenses"],
    queryFn: async () => {
      const res = await api<{ expenses: Expense[] }>("/api/expenses");
      const expenses = await Promise.all(
        res.expenses.map(async (e) => {
          const hk = (e.encrypted ? await resolveEncryptionKey(e.encryptionEpoch ?? 1) : null);
          const expense = hk ? await decryptExpense(e, hk) : e;
          const lineItems = await Promise.all((e.lineItems ?? []).map(async item => {
            // Old clients marked plaintext names with the parent nonce.
            if (!item.encrypted || item.nonce === e.nonce) return item;
            const key = await resolveEncryptionKey(item.encryptionEpoch ?? 1);
            const decrypted = await decryptTodo({ ...item, title: item.name }, key);
            return { ...item, name: decrypted.title };
          }));
          return { ...expense, lineItems };
        }),
      );
      return { ...res, expenses };
    },
  });
}

export function useCreateExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data: Record<string, unknown>) => {
      const { key: hk, epoch } = await resolveActiveEncryptionKey();
      const enc = await encryptExpense(
        {
          title: data.title as string,
          description: data.description as string | null,
        },
        hk,
        epoch,
      );
      return apiPost("/api/expenses", { ...data, ...enc, ...await encryptLineItems(data, hk, epoch) });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["expenses"] });
      qc.invalidateQueries({ queryKey: ["settle-up"] });
      qc.invalidateQueries({ queryKey: ["expense-analytics"] });
      qc.invalidateQueries({ queryKey: ["balances"] });
    },
  });
}

export function useSettleUp() {
  return useQuery({
    queryKey: ["settle-up"],
    queryFn: () =>
      api<{
        settlements: {
          from: string;
          to: string;
          fromName: string;
          toName: string;
          amount: number;
        }[];
        currency: string;
      }>("/api/expenses/settle-up"),
  });
}

export function useExpenseAttachments(expenseId: string | null) {
  return useQuery({
    queryKey: ["expense-attachments", expenseId],
    queryFn: async () => {
      if (!expenseId) return { attachments: [] };
      const res = await api<{ attachments: ExpenseAttachment[] }>(
        `/api/expenses/${expenseId}/attachments`,
      );
      const attachments = await Promise.all(
        res.attachments.map(async (a) => {
          const hk = (a.encrypted ? await resolveEncryptionKey(a.encryptionEpoch ?? 1) : null);
          return hk ? decryptAttachment(a, hk) : a;
        }),
      );
      return { ...res, attachments };
    },
    enabled: !!expenseId,
  });
}

export function useAddAttachment() {
  const qc = useQueryClient();
  return useMutation({
    meta: { reportFailure: true },
    mutationFn: async ({
      expenseId,
      type,
      content,
      mimeType,
      fileName,
    }: {
      expenseId: string;
      type: "note" | "photo";
      content: string;
      mimeType?: string;
      fileName?: string;
    }) => {
      const { key: hk, epoch } = await resolveActiveEncryptionKey();
      const enc = await encryptAttachment(content, hk, epoch);
      return apiPost(`/api/expenses/${expenseId}/attachments`, {
        type,
        mimeType,
        fileName,
        ...enc,
      });
    },
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({
        queryKey: ["expense-attachments", vars.expenseId],
      });
      qc.invalidateQueries({ queryKey: ["expenses"] });
    },
  });
}

export function useDeleteAttachment() {
  const qc = useQueryClient();
  return useMutation({
    meta: { reportFailure: true },
    mutationFn: ({
      expenseId,
      attachmentId,
    }: {
      expenseId: string;
      attachmentId: string;
    }) => apiDelete(`/api/expenses/${expenseId}/attachments/${attachmentId}`),
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({
        queryKey: ["expense-attachments", vars.expenseId],
      });
      qc.invalidateQueries({ queryKey: ["expenses"] });
    },
  });
}

export function useExpenseAnalytics(
  period: "week" | "month" | "year" = "month",
) {
  return useQuery({
    queryKey: ["expense-analytics", period],
    queryFn: () =>
      api<{
        baseCurrency: string;
        period: string;
        totalSpend: number;
        /** Refunds and deposits in the period, already taken off totalSpend. Missing before 1.6. */
        totalCredits?: number;
        averagePerDay: number;
        byCategory: { category: string; total: number; percentage: number }[];
        byMember: {
          memberId: string;
          displayName: string;
          totalPaid: number;
          totalOwed: number;
        }[];
        overTime: { date: string; total: number }[];
      }>(`/api/expenses/analytics?period=${period}`),
  });
}

export function useExchangeRates(base?: string) {
  return useQuery({
    queryKey: ["exchange-rates", base],
    queryFn: () =>
      api<{ base: string; rates: Record<string, number>; fetchedAt: string }>(
        `/api/expenses/rates?base=${base || "EUR"}`,
      ),
    staleTime: 1000 * 60 * 60, // 1 hour
    enabled: !!base,
  });
}

export function useBaseCurrency() {
  return useQuery({
    queryKey: ["base-currency"],
    queryFn: () =>
      api<{ baseCurrency: string }>("/api/households/base-currency"),
  });
}

export function useSetBaseCurrency() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (currency: string) =>
      apiPatch("/api/households/base-currency", { currency }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["base-currency"] });
      qc.invalidateQueries({ queryKey: ["expense-analytics"] });
      qc.invalidateQueries({ queryKey: ["balances"] });
    },
  });
}

export function useDeleteExpense() {
  const qc = useQueryClient();
  return useMutation({
    meta: { reportFailure: true },
    mutationFn: (id: string) => apiDelete(`/api/expenses/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["expenses"] });
      qc.invalidateQueries({ queryKey: ["balances"] });
      // Refunds of a deleted purchase are deleted with it.
      qc.invalidateQueries({ queryKey: ["expense-credits"] });
      qc.invalidateQueries({ queryKey: ["settle-up"] });
    },
  });
}

export function useUpdateExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      ...data
    }: Record<string, unknown> & { id: string }) => {
      const { key: hk, epoch } = await resolveActiveEncryptionKey();
      if (data.title) {
        const enc = await encryptExpense(
          {
            title: data.title as string,
            description: data.description as string | null,
          },
          hk,
          epoch,
        );
        return apiPatch(`/api/expenses/${id}`, { ...data, ...enc, ...await encryptLineItems(data, hk, epoch) });
      }
      return apiPatch(`/api/expenses/${id}`, data);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["expenses"] });
      qc.invalidateQueries({ queryKey: ["balances"] });
      qc.invalidateQueries({ queryKey: ["refundable"] });
      qc.invalidateQueries({ queryKey: ["settle-up"] });
    },
  });
}

// ── Subscriptions ──

export function useSubscriptions() {
  return useQuery({
    queryKey: ["subscriptions"],
    queryFn: async () => {
      const res = await api<{ subscriptions: Subscription[] }>(
        "/api/subscriptions",
      );
      const subscriptions = await Promise.all(
        res.subscriptions.map(async (s) => {
          const hk = (s.encrypted ? await resolveEncryptionKey(s.encryptionEpoch ?? 1) : null);
          return hk ? decryptSubscription(s, hk) : s;
        }),
      );
      return { ...res, subscriptions };
    },
  });
}

export function useCreateSubscription() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data: Record<string, unknown>) => {
      const { key: hk, epoch } = await resolveActiveEncryptionKey();
      const enc = await encryptSubscription(
        {
          name: data.name as string,
          description: data.description as string | null,
        },
        hk,
        epoch,
      );
      return apiPost("/api/subscriptions", { ...data, ...enc });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["subscriptions"] });
      qc.invalidateQueries({ queryKey: ["balances"] });
    },
  });
}

export function useDeleteSubscription() {
  const qc = useQueryClient();
  return useMutation({
    meta: { reportFailure: true },
    mutationFn: (id: string) => apiDelete(`/api/subscriptions/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["subscriptions"] });
      qc.invalidateQueries({ queryKey: ["balances"] });
    },
  });
}

export function useUpdateSubscription() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      ...data
    }: Record<string, unknown> & { id: string }) => {
      const { key: hk, epoch } = await resolveActiveEncryptionKey();
      if (data.name) {
        const enc = await encryptSubscription(
          {
            name: data.name as string,
            description: data.description as string | null,
          },
          hk,
          epoch,
        );
        return apiPatch(`/api/subscriptions/${id}`, { ...data, ...enc });
      }
      return apiPatch(`/api/subscriptions/${id}`, data);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["subscriptions"] });
      qc.invalidateQueries({ queryKey: ["balances"] });
    },
  });
}

// ── User Preferences ──

export function usePreferences() {
  return useQuery({
    queryKey: ["preferences"],
    queryFn: () => api<UserPreferences>("/api/user/preferences"),
  });
}

export function useEntitlements(userId: string | undefined) {
  return useQuery({
    queryKey: ["entitlements", userId],
    queryFn: () => api<UserEntitlements>("/api/user/entitlements"),
    refetchInterval: query => query.state.data?.provider === "microsoft" ? 5 * 60 * 1000 : false,
    staleTime: 5 * 60 * 1000,
    enabled: !!userId,
  });
}

// ── Leave Household ──

export function useLeaveHousehold() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiPost<{ success: boolean; token: string }>("/api/members/leave", {}),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["members"] });
    },
  });
}

// ── Invitations ──

export function useInvitations() {
  return useQuery({
    queryKey: ["invitations"],
    queryFn: () =>
      api<{
        invitations: HouseholdInvitation[];
        stats: Record<string, number>;
      }>("/api/invitations/list"),
  });
}

// ── Access requests + keys + epochs (Phase 6) ──

export type AccessRequestKind = "DEVICE_ENROLLMENT" | "HOUSEHOLD_JOIN";

export interface AccessRequestSummary {
  id: string;
  householdId: string;
  kind: AccessRequestKind;
  requesterUserId: string;
  requesterUserName?: string | null;
  requesterUserEmail?: string | null;
  requesterDeviceName?: string | null;
  requesterDeviceFingerprint?: string | null;
  requesterDevicePublicKey?: string | null;
  invitationId?: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED" | "EXPIRED";
  expiresAt: string;
  createdAt: string;
  approvedByUserId?: string | null;
  approvedAt?: string | null;
  rejectedAt?: string | null;
}

export function usePendingRequests(
  scope: "incoming" | "outgoing" = "incoming",
  options?: { refetchIntervalMs?: number },
) {
  return useQuery({
    queryKey: ["access-requests", scope],
    queryFn: () =>
      api<{ requests: AccessRequestSummary[] }>(
        `/api/access/requests?scope=${scope}`,
      ),
    refetchOnReconnect: true,
    refetchInterval: options?.refetchIntervalMs ?? 30_000, // fallback if SSE is absent
  });
}

export function useCreateAccessRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      kind: AccessRequestKind;
      householdId?: string;
      invitationCode?: string;
      requesterDevicePublicKey: string;
      requesterDeviceFingerprint: string;
      requesterDeviceName?: string;
    }) =>
      apiPost<{ id: string; verificationCode: string; expiresAt: string }>(
        "/api/access/requests",
        body,
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["access-requests"] }),
  });
}

export function useApproveAccessRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: {
      id: string;
      verificationCode: string;
      sealedHK: string;
      sealedPersonalKey?: string;
    }) =>
      apiPost<{ ok: boolean; deviceId: string }>(
        `/api/access/requests/${args.id}/approve`,
        {
          verificationCode: args.verificationCode,
          sealedHK: args.sealedHK,
          sealedPersonalKey: args.sealedPersonalKey,
        },
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["access-requests"] });
      qc.invalidateQueries({ queryKey: ["key-state"] });
      qc.invalidateQueries({ queryKey: ["devices"] });
      qc.invalidateQueries({ queryKey: ["personal-key-state"] });
      qc.invalidateQueries({ queryKey: ["members"] });
    },
  });
}

export function useRejectAccessRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiPost<{ ok: boolean }>(`/api/access/requests/${id}/reject`, {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["access-requests"] }),
  });
}

export function useResendAccessRequest() {
  return useMutation({
    mutationFn: (id: string) =>
      apiPost<{ verificationCode: string }>(
        `/api/access/requests/${id}/resend`,
        {},
      ),
  });
}

export function useKeyState(householdId: string | undefined) {
  return useQuery({
    queryKey: ["key-state", householdId],
    enabled: !!householdId,
    queryFn: () =>
      api<{
        currentEpoch: number;
        myEpochs: number[];
        missingAtEpoch: { deviceId: string; epoch: number }[];
        revokedDeviceIds?: string[];
      }>(`/api/households/${householdId}/key-state`),
    refetchOnReconnect: true,
    refetchInterval: 60_000,
  });
}

export function useUploadEnvelope() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: {
      householdId: string;
      deviceId: string;
      sealedHK: string;
      keyEpoch: number;
    }) =>
      apiPost(`/api/households/${args.householdId}/envelopes`, {
        deviceId: args.deviceId,
        sealedHK: args.sealedHK,
        keyEpoch: args.keyEpoch,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["key-state"] }),
  });
}

export function useCommitEpoch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: {
      householdId: string;
      fromEpoch: number;
      toEpoch: number;
      envelopes: { deviceId: string; sealedHK: string }[];
    }) =>
      apiPost(`/api/households/${args.householdId}/epochs/commit`, {
        fromEpoch: args.fromEpoch,
        toEpoch: args.toEpoch,
        envelopes: args.envelopes,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["key-state"] }),
  });
}

export function useTriggerRotation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (householdId: string) =>
      apiPost(`/api/households/${householdId}/epochs/rotate`, {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["key-state"] }),
  });
}

export function useHouseholdDevicesNew(householdId: string | undefined) {
  return useQuery({
    queryKey: ["devices", householdId],
    enabled: !!householdId,
    queryFn: () =>
      api<{
        devices: {
          id: string;
          name: string | null;
          userId: string;
          fingerprint: string | null;
          createdAt: string;
        }[];
      }>(`/api/households/${householdId}/devices`),
  });
}

export function useCancelAccessRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiPost(`/api/access/requests/${id}/cancel`, {}),
    onSettled: () => qc.invalidateQueries({ queryKey: ["access-requests"] }),
  });
}

export function useRemoveHouseholdDevice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: { householdId: string; deviceId: string }) =>
      apiDelete(`/api/households/${args.householdId}/devices/${args.deviceId}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["devices"] });
      qc.invalidateQueries({ queryKey: ["key-state"] });
    },
  });
}
