import { useState } from "react";
import { View, Text, Pressable } from "react-native";
import { useTranslation } from "react-i18next";
import { Scale } from "lucide-react-native";
import type { Chore } from "@wohnly/shared";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useChoreWorkload } from "@/lib/api/chore-planning";
import { formatEffort, formatTurnDate, loadBars, personName, suggestionAction, type PlanningMember } from "@/lib/chores/planning";
import { Button } from "@/components/ui/Button";

interface Props {
  chores: Chore[];
  members: PlanningMember[];
  myId?: string;
  /** Opens the swap sheet prefilled with the suggested hand-off. */
  onSuggestSwap: (s: { choreId: string; date: string; fromMemberId: string; toMemberId: string; mode: "give" | "offer" }) => void;
}

/**
 * Effort points of everyone's upcoming turns, so a week where one person has
 * the bathroom, the kitchen and the floors shows up before it happens.
 */
export function ChoreWorkloadCard({ chores, members, myId, onSuggestSwap }: Props) {
  const colors = Colors[useColorScheme() ?? "light"];
  const { t, i18n } = useTranslation();
  const [days, setDays] = useState<7 | 14>(7);
  const { data, isLoading, isError, refetch } = useChoreWorkload(days);

  const fallback = t("common.member", "Member");
  const people: PlanningMember[] = members.length ? members : (data?.people ?? []);
  const name = (id: string) => (id === myId ? t("chorePlanning.you") : personName(id, people, fallback));
  const choreTitle = (id: string) => chores.find((c) => c.id === id)?.title ?? t("chorePlanning.aChore");
  const bars = loadBars(data);
  const suggestion = data?.suggestion ?? null;
  const action = suggestionAction(suggestion, myId);
  const hasTurns = (data?.occurrences.length ?? 0) > 0;

  return (
    <View
      style={{ backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 16, marginBottom: 12 }}
      accessibilityLabel={t("chorePlanning.workloadTitle", { count: days })}
    >
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 }}>
          <Scale size={18} color={colors.primary} />
          <Text style={{ fontSize: 16, fontWeight: "700", color: colors.text, flexShrink: 1 }} accessibilityRole="header">
            {t("chorePlanning.workloadTitle", { count: days })}
          </Text>
        </View>
        <View style={{ flexDirection: "row", backgroundColor: colors.muted, borderRadius: 10, padding: 2 }} accessibilityRole="tablist">
          {([7, 14] as const).map((d) => (
            <Pressable
              key={d}
              onPress={() => setDays(d)}
              accessibilityRole="tab"
              accessibilityState={{ selected: days === d }}
              style={{ paddingHorizontal: 10, minHeight: 44, minWidth: 44, alignItems: "center", justifyContent: "center", borderRadius: 8, backgroundColor: days === d ? colors.card : "transparent" }}
            >
              <Text style={{ fontSize: 13, fontWeight: "600", color: days === d ? colors.text : colors.textSecondary }}>
                {t(d === 7 ? "chorePlanning.days7" : "chorePlanning.days14")}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
      <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 4 }}>{t("chorePlanning.workloadHint")}</Text>

      {isLoading && <Text style={{ color: colors.textSecondary, marginTop: 12 }}>{t("common.loading", "Loading...")}</Text>}
      {isError && !data && (
        <Pressable onPress={() => refetch()} accessibilityRole="button" style={{ marginTop: 12, minHeight: 44, justifyContent: "center" }}>
          <Text style={{ color: colors.destructive }}>{t("chorePlanning.loadFailed")}</Text>
        </Pressable>
      )}

      {data && !hasTurns && <Text style={{ color: colors.textSecondary, marginTop: 12 }}>{t("chorePlanning.noTurns")}</Text>}

      {data && hasTurns && (
        <View style={{ marginTop: 12, gap: 10 }}>
          {bars.map((bar) => (
            <View
              key={bar.memberId}
              accessible
              accessibilityLabel={t("chorePlanning.memberLoad", { name: name(bar.memberId), points: formatEffort(bar.effort, i18n.language), turns: bar.turns })}
            >
              <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 8, justifyContent: "space-between", marginBottom: 4 }}>
                <Text style={{ fontSize: 14, fontWeight: bar.isMe ? "700" : "500", color: colors.text }}>{name(bar.memberId)}</Text>
                <Text style={{ fontSize: 13, color: colors.textSecondary }}>
                  {t("chorePlanning.pointsAndTurns", { points: formatEffort(bar.effort, i18n.language), turns: bar.turns })}
                </Text>
              </View>
              <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.muted, overflow: "hidden" }}>
                <View style={{ width: `${Math.max(bar.share * 100, bar.effort > 0 ? 4 : 0)}%`, height: 8, borderRadius: 4, backgroundColor: bar.isMe ? colors.primary : colors.calendarChore }} />
              </View>
            </View>
          ))}
          {data.unassignedEffort > 0 && (
            <Text style={{ fontSize: 12, color: colors.textSecondary }}>
              {t("chorePlanning.unassigned", { points: formatEffort(data.unassignedEffort, i18n.language) })}
            </Text>
          )}
        </View>
      )}

      {data && hasTurns && !suggestion && bars.length > 1 && (
        <Text style={{ fontSize: 13, color: colors.success, marginTop: 12, fontWeight: "600" }}>{t("chorePlanning.balanced")}</Text>
      )}

      {suggestion && (
        <View style={{ marginTop: 12, padding: 12, borderRadius: 12, backgroundColor: colors.primary + "12", gap: 10 }}>
          <Text style={{ fontSize: 14, color: colors.text, lineHeight: 20 }}>
            {t(action === "ask" ? "chorePlanning.suggestionGive" : action === "offer" ? "chorePlanning.suggestionTake" : "chorePlanning.suggestionOthers", {
              to: personName(suggestion.toMemberId, people, fallback),
              from: personName(suggestion.fromMemberId, people, fallback),
              chore: choreTitle(suggestion.choreId),
              date: formatTurnDate(suggestion.date, i18n.language),
            })}
          </Text>
          {action && (
            <Button
              size="sm"
              onPress={() => onSuggestSwap({ ...suggestion, mode: action === "ask" ? "give" : "offer" })}
              accessibilityHint={t("chorePlanning.consentNote", { name: personName(action === "ask" ? suggestion.toMemberId : suggestion.fromMemberId, people, fallback) })}
            >
              {action === "ask" ? t("chorePlanning.askName", { name: personName(suggestion.toMemberId, people, fallback) }) : t("chorePlanning.offerToTake")}
            </Button>
          )}
        </View>
      )}
    </View>
  );
}
