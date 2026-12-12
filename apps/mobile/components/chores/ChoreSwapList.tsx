import { useState } from "react";
import { View, Text } from "react-native";
import { useTranslation } from "react-i18next";
import { ArrowLeftRight } from "lucide-react-native";
import type { Chore, ChoreSwap } from "@wohnly/shared";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { Button } from "@/components/ui/Button";
import { useCancelChoreSwap, useChoreSwaps, useRespondChoreSwap } from "@/lib/api/chore-planning";
import { formatTurnDate, personName, swapRole, type PlanningMember } from "@/lib/chores/planning";

interface Props {
  chores: Chore[];
  members: PlanningMember[];
}

/**
 * Requests waiting for an answer and agreed swaps still ahead. Pending swaps
 * between two other members stay out of the way.
 */
export function ChoreSwapList({ chores, members }: Props) {
  const colors = Colors[useColorScheme() ?? "light"];
  const { t, i18n } = useTranslation();
  const { data } = useChoreSwaps();
  const respond = useRespondChoreSwap();
  const cancel = useCancelChoreSwap();
  const [error, setError] = useState<string | null>(null);

  const myId = data?.myMemberId;
  const swaps = (data?.swaps ?? []).filter((s) => myId && swapRole(s, myId) !== "other");
  if (!myId || swaps.length === 0) return null;

  const fallback = t("common.member", "Member");
  const nameOf = (s: ChoreSwap, id: string) => {
    const embedded = s.fromMember?.id === id ? s.fromMember : s.toMember?.id === id ? s.toMember : undefined;
    return personName(id, members, embedded?.displayName || embedded?.email || fallback);
  };
  const title = (id?: string | null) => chores.find((c) => c.id === id)?.title ?? t("chorePlanning.aChore");
  const when = (key?: string | null) => (key ? formatTurnDate(key, i18n.language) : "");
  const onError = (err: unknown) => {
    const status = (err as { status?: number }).status;
    setError(status === 409 ? t("chorePlanning.errorChanged") : err instanceof Error ? err.message : t("common.error"));
  };

  const describe = (s: ChoreSwap) => {
    const role = swapRole(s, myId);
    const base = { chore: title(s.choreId), date: when(s.occurrenceDate) };
    const back = s.returnChoreId && s.returnDate
      ? ` ${t("chorePlanning.inReturnSummary", { chore: title(s.returnChoreId), date: when(s.returnDate) })}`
      : "";
    if (role === "incoming") {
      return s.toMemberId === myId
        ? t("chorePlanning.incomingGive", { ...base, name: nameOf(s, s.fromMemberId) }) + back
        : t("chorePlanning.incomingOffer", { ...base, name: nameOf(s, s.toMemberId) });
    }
    if (role === "outgoing") {
      const other = s.fromMemberId === myId ? s.toMemberId : s.fromMemberId;
      return t("chorePlanning.outgoing", { ...base, name: nameOf(s, other) }) + back;
    }
    if (s.toMemberId === myId) return t("chorePlanning.acceptedMine", { ...base, name: nameOf(s, s.fromMemberId) }) + back;
    if (s.fromMemberId === myId) return t("chorePlanning.acceptedTheirs", { ...base, name: nameOf(s, s.toMemberId) }) + back;
    return t("chorePlanning.acceptedOthers", { ...base, from: nameOf(s, s.fromMemberId), to: nameOf(s, s.toMemberId) }) + back;
  };

  return (
    <View style={{ backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 16, marginBottom: 12, gap: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <ArrowLeftRight size={18} color={colors.primary} />
        <Text style={{ fontSize: 16, fontWeight: "700", color: colors.text }} accessibilityRole="header">{t("chorePlanning.swapsTitle")}</Text>
      </View>
      {swaps.map((s) => {
        const role = swapRole(s, myId);
        return (
          <View key={s.id} style={{ gap: 8 }}>
            <Text style={{ fontSize: 14, color: colors.text, lineHeight: 20 }}>{describe(s)}</Text>
            {role === "incoming" && (
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Button size="sm" style={{ flex: 1 }} loading={respond.isPending && respond.variables?.swapId === s.id && respond.variables.accept}
                  onPress={() => { setError(null); respond.mutate({ swapId: s.id, accept: true }, { onError }); }}>
                  {t("chorePlanning.accept")}
                </Button>
                <Button size="sm" variant="outline" style={{ flex: 1 }} loading={respond.isPending && respond.variables?.swapId === s.id && !respond.variables.accept}
                  onPress={() => { setError(null); respond.mutate({ swapId: s.id, accept: false }, { onError }); }}>
                  {t("chorePlanning.decline")}
                </Button>
              </View>
            )}
            {role === "outgoing" && (
              <Button size="sm" variant="ghost" loading={cancel.isPending && cancel.variables === s.id}
                onPress={() => { setError(null); cancel.mutate(s.id, { onError }); }}>
                {t("chorePlanning.withdraw")}
              </Button>
            )}
          </View>
        );
      })}
      {error && <Text style={{ color: colors.destructive }} accessibilityRole="alert">{error}</Text>}
      <Text style={{ fontSize: 12, color: colors.textSecondary }}>{t("chorePlanning.rotationNote")}</Text>
    </View>
  );
}
