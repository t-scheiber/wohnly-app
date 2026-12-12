import { useMemo, useState } from "react";
import { View, Text, Pressable, ScrollView } from "react-native";
import { useTranslation } from "react-i18next";
import { format } from "date-fns";
import type { Chore } from "@wohnly/shared";
import { AppModal } from "@/components/ui/AppModal";
import { Button } from "@/components/ui/Button";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useChoreWorkload, useRequestChoreSwap } from "@/lib/api/chore-planning";
import { formatTurnDate, myTurns, personName, returnTurns, type PlanningMember } from "@/lib/chores/planning";

export type SwapDraft = {
  choreId: string;
  /** give: I hand over my turn. offer: I take someone else's turn. */
  mode: "give" | "offer";
  date?: string;
  fromMemberId?: string;
  toMemberId?: string;
};

interface Props {
  draft: SwapDraft | null;
  onClose: () => void;
  onSent: (name: string) => void;
  chores: Chore[];
  members: PlanningMember[];
  myId?: string;
}

function Choice({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const colors = Colors[useColorScheme() ?? "light"];
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected, checked: selected }}
      style={({ pressed }) => ({
        paddingHorizontal: 12,
        minHeight: 44,
        justifyContent: "center",
        borderRadius: 10,
        borderWidth: selected ? 1.5 : 1,
        borderColor: selected ? colors.primary : colors.border,
        backgroundColor: selected ? colors.primary + "14" : colors.card,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Text style={{ color: selected ? colors.primary : colors.text, fontWeight: selected ? "600" : "400" }}>{label}</Text>
    </Pressable>
  );
}

/**
 * Asks another member to take one turn. Nothing changes until they accept,
 * and after that turn the rotation continues exactly as before.
 */
export function ChoreSwapSheet({ draft, onClose, onSent, chores, members, myId }: Props) {
  const colors = Colors[useColorScheme() ?? "light"];
  const { t, i18n } = useTranslation();
  const { data: workload, isLoading } = useChoreWorkload(14);
  const request = useRequestChoreSwap();
  const [date, setDate] = useState<string | null>(null);
  const [otherId, setOtherId] = useState<string | null>(null);
  const [returnKey, setReturnKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // A new draft starts a fresh form (React's "adjust state on prop change").
  const [shownDraft, setShownDraft] = useState<SwapDraft | null>(null);
  if (draft !== shownDraft) {
    setShownDraft(draft);
    setDate(draft?.date ?? null);
    setOtherId(draft ? (draft.mode === "give" ? draft.toMemberId ?? null : draft.fromMemberId ?? null) : null);
    setReturnKey(null);
    setError(null);
  }

  const todayKey = format(new Date(), "yyyy-MM-dd");
  const fallback = t("common.member", "Member");
  const chore = chores.find((c) => c.id === draft?.choreId);
  const title = (id: string) => chores.find((c) => c.id === id)?.title ?? t("chorePlanning.aChore");
  const others = members.filter((m) => m.id !== myId);

  const turns = useMemo(
    () => (draft && myId && draft.mode === "give" ? myTurns(workload, draft.choreId, myId, todayKey) : []),
    [draft, myId, workload, todayKey],
  );
  const giveBack = useMemo(
    () => (draft?.mode === "give" && otherId && myId && date ? returnTurns(workload, otherId, myId, todayKey, { choreId: draft.choreId, date }) : []),
    [draft, otherId, myId, date, workload, todayKey],
  );

  if (!draft) return null;
  const otherName = otherId ? personName(otherId, members, fallback) : "";
  const [returnChoreId, returnDate] = returnKey ? returnKey.split("|") : [null, null];
  const canSend = !!date && !!otherId && !!myId && !request.isPending;

  const send = () => {
    if (!date || !otherId || !myId) return;
    setError(null);
    request.mutate(
      {
        choreId: draft.choreId,
        date,
        fromMemberId: draft.mode === "give" ? myId : otherId,
        toMemberId: draft.mode === "give" ? otherId : myId,
        returnChoreId,
        returnDate,
      },
      {
        onSuccess: () => onSent(otherName),
        onError: (err) => {
          const status = (err as { status?: number }).status;
          setError(status === 409 ? t("chorePlanning.errorChanged") : err instanceof Error ? err.message : t("common.error"));
        },
      },
    );
  };

  return (
    <AppModal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }} keyboardShouldPersistTaps="handled">
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <Text style={{ fontSize: 20, fontWeight: "700", color: colors.text, flexShrink: 1 }} accessibilityRole="header">
              {draft.mode === "give" ? t("chorePlanning.swapTitle") : t("chorePlanning.offerTitle")}
            </Text>
            <Pressable onPress={onClose} accessibilityRole="button" hitSlop={12} style={{ minHeight: 44, justifyContent: "center" }}>
              <Text style={{ fontSize: 16, color: colors.textSecondary }}>{t("common.cancel")}</Text>
            </Pressable>
          </View>
          <Text style={{ fontSize: 16, fontWeight: "600", color: colors.text }}>{chore?.title ?? t("chorePlanning.aChore")}</Text>

          {draft.mode === "give" ? (
            <>
              <View style={{ gap: 8 }}>
                <Text style={{ fontSize: 14, fontWeight: "600", color: colors.text }}>{t("chorePlanning.whichTurn")}</Text>
                {isLoading && <Text style={{ color: colors.textSecondary }}>{t("common.loading", "Loading...")}</Text>}
                {!isLoading && turns.length === 0 && <Text style={{ color: colors.textSecondary }}>{t("chorePlanning.noOwnTurns")}</Text>}
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }} accessibilityRole="radiogroup">
                  {turns.map((o) => (
                    <Choice key={o.date} label={formatTurnDate(o.date, i18n.language)} selected={date === o.date} onPress={() => { setDate(o.date); setReturnKey(null); }} />
                  ))}
                </View>
              </View>

              <View style={{ gap: 8 }}>
                <Text style={{ fontSize: 14, fontWeight: "600", color: colors.text }}>{t("chorePlanning.whoTakesIt")}</Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }} accessibilityRole="radiogroup">
                  {others.map((m) => (
                    <Choice key={m.id} label={personName(m.id, members, fallback)} selected={otherId === m.id} onPress={() => { setOtherId(m.id); setReturnKey(null); }} />
                  ))}
                </View>
              </View>

              {otherId && date && (
                <View style={{ gap: 8 }}>
                  <Text style={{ fontSize: 14, fontWeight: "600", color: colors.text }}>{t("chorePlanning.inReturn", { name: otherName })}</Text>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }} accessibilityRole="radiogroup">
                    <Choice label={t("chorePlanning.nothingInReturn")} selected={!returnKey} onPress={() => setReturnKey(null)} />
                    {giveBack.slice(0, 12).map((o) => {
                      const k = `${o.choreId}|${o.date}`;
                      return (
                        <Choice
                          key={k}
                          label={`${title(o.choreId)} · ${formatTurnDate(o.date, i18n.language)}`}
                          selected={returnKey === k}
                          onPress={() => setReturnKey(k)}
                        />
                      );
                    })}
                  </View>
                </View>
              )}
            </>
          ) : (
            <Text style={{ fontSize: 15, color: colors.text, lineHeight: 21 }}>
              {t("chorePlanning.offerSummary", { name: otherName, date: date ? formatTurnDate(date, i18n.language) : "" })}
            </Text>
          )}

          {otherId && (
            <Text style={{ fontSize: 13, color: colors.textSecondary, lineHeight: 19 }}>{t("chorePlanning.consentNote", { name: otherName })}</Text>
          )}
          {error && <Text style={{ color: colors.destructive }} accessibilityRole="alert">{error}</Text>}

          <Button onPress={send} disabled={!canSend} loading={request.isPending}>
            {t("chorePlanning.sendRequest")}
          </Button>
        </ScrollView>
      </View>
    </AppModal>
  );
}
