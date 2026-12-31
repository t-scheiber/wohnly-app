import { noteSomethingDone } from "@/lib/rating";
import { useState, useCallback, useMemo } from "react";
import { Stack } from "expo-router";
import { View, Text, SectionList, TouchableOpacity, RefreshControl, Pressable } from "react-native";
import { AppModal } from "@/components/ui/AppModal";
import { ListEmpty } from "@/components/ui/ListEmpty";
import { startOfDay, isSameDay } from "date-fns";
import { useChores, useDeleteChore, useBreakMode, useNudgeChore, useHouseholdMembers } from "@/lib/api/queries";
import { useCompleteChoreOnce, newRequestId } from "@/lib/api/chore-planning";
import { ChoreWorkloadCard } from "@/components/chores/ChoreWorkloadCard";
import { ChoreSwapList } from "@/components/chores/ChoreSwapList";
import { ChoreSwapSheet, type SwapDraft } from "@/components/chores/ChoreSwapSheet";
import { LastSpareDialog } from "@/components/chores/LastSpareDialog";
import { personName } from "@/lib/chores/planning";
import { useLiveRefresh } from "@/lib/hooks/useLiveRefresh";
import { AddChoreForm } from "@/components/forms/AddChoreForm";
import { ChoreAnalytics } from "@/components/chores/ChoreAnalytics";
import { Leaderboard } from "@/components/chores/Leaderboard";
import { ArrowLeftRight, Bell, PauseCircle, Plus, X } from "lucide-react-native";
import SwipeableListItem from "@/components/list/SwipeableListItem";
import SelectModeBar from "@/components/list/SelectModeBar";
import { useSelectMode } from "@/hooks/useSelectMode";
import { notifySuccess, notifyWarning } from "@/lib/utils/haptics";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { AdBanner } from "@/components/common/AdBanner";
import { HelpButton } from "@/components/common/HelpButton";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { getChoreOccurrences } from "@wohnly/shared";
import type { Chore } from "@wohnly/shared";
import { upperForLocale } from "@/lib/i18n/upper";

const frequencyLabelKeys: Record<string, string> = {
  daily: "chores.daily",
  weekly: "chores.weekly",
  biweekly: "chores.biweekly",
  monthly: "chores.monthly",
};

const frequencyColors: Record<string, string> = {
  daily: "#dc2626",
  weekly: "#b45309",
  biweekly: "#2563eb",
  monthly: "#7c3aed",
};

const DAY_NAME_KEYS = ["chores.sun", "chores.mon", "chores.tue", "chores.wed", "chores.thu", "chores.fri", "chores.sat"];

function formatSchedule(chore: Chore, t: TFunction): string {
  const base = frequencyLabelKeys[chore.frequency] ? t(frequencyLabelKeys[chore.frequency]) : chore.frequency;
  if ((chore.frequency === "weekly" || chore.frequency === "biweekly") && chore.dayOfWeek != null) {
    return `${base} · ${t(DAY_NAME_KEYS[chore.dayOfWeek])}`;
  }
  if (chore.frequency === "monthly" && (chore as any).dayOfMonth != null) {
    return `${base} · ${t("chores.dayN", { defaultValue: "Day {{day}}", day: (chore as any).dayOfMonth })}`;
  }
  return base;
}

function isDueToday(chore: Chore): boolean {
  const today = startOfDay(new Date());
  // If already done today, not due
  if (chore.lastDone && isSameDay(new Date(chore.lastDone), today)) return false;

  const occurrences = getChoreOccurrences(
    {
      frequency: chore.frequency,
      dayOfWeek: chore.dayOfWeek,
      lastCompleted: chore.lastDone,
      createdAt: chore.createdAt,
    },
    today,
    today
  );
  return occurrences.length > 0;
}

export default function ChoresScreen() {
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const { t, i18n } = useTranslation();

  const { data, refetch, isLoading, error } = useChores();
  useLiveRefresh(["chores", "chore-swaps"], 15_000);
  const completeChore = useCompleteChoreOnce();
  const { data: membersData } = useHouseholdMembers();
  const members = membersData?.members ?? [];
  const myId = members.find((m) => m.isCurrentUser)?.id;
  const [swapDraft, setSwapDraft] = useState<SwapDraft | null>(null);
  const [lastSpareChore, setLastSpareChore] = useState<Chore | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const deleteChore = useDeleteChore();
  const { data: breakModeData } = useBreakMode();
  const nudgeChore = useNudgeChore();
  const [showForm, setShowForm] = useState(false);
  const [editingChore, setEditingChore] = useState<Chore | null>(null);
  const [showAnalytics, setShowAnalytics] = useState(false);

  const isBreakActive = breakModeData?.breakMode?.active ?? false;

  const selectMode = useSelectMode();

  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await refetch();
    setRefreshing(false);
  }, [refetch]);

  const allChores = data?.chores ?? [];

  const sections = useMemo(() => {
    const chores = data?.chores ?? [];
    const dueToday = chores.filter((c) => isDueToday(c));

    const result = [];
    if (dueToday.length > 0) {
      result.push({ title: t("chores.dueToday"), data: dueToday });
    }
    if (chores.length > 0) {
      result.push({ title: t("chores.allChores"), data: chores });
    }
    return result;
  }, [data?.chores, t]);

  /** One request ID per tap; React Query retries reuse it, so nothing runs twice. */
  const finishChore = async (chore: Chore, lastSpare?: boolean) => {
    const requestId = await newRequestId();
    completeChore.mutate(
      { choreId: chore.id, requestId, lastSpare },
      {
        onSuccess: (res) => {
          notifySuccess();
          void noteSomethingDone();
          setLastSpareChore(null);
          const item = chore.restockName ?? "";
          if (res.restock.status === "added") setNotice(t("chorePlanning.restockAdded", { item }));
          else if (res.restock.status === "already_listed") setNotice(t("chorePlanning.restockAlready", { item }));
        },
        onError: (err) => {
          setLastSpareChore(null);
          setNotice(err instanceof Error ? err.message : t("common.error"));
        },
      },
    );
  };

  const handleComplete = (chore: Chore) => {
    if (chore.restockEnabled && chore.restockName) {
      setLastSpareChore(chore);
      return;
    }
    void finishChore(chore);
  };

  const canSwap = (chore: Chore) =>
    !!myId && !isBreakActive && members.length > 1 && !!chore.assignments?.some((a) => a.memberId === myId);

  const handleDelete = (id: string) => {
    notifyWarning();
    deleteChore.mutate(id);
  };

  /** Only when it's someone else's turn: nobody needs to remind themselves. */
  const canNudge = (chore: Chore) =>
    chore.currentAssignee
      ? chore.currentAssignee.id !== myId
      : !!chore.assignments?.some((a) => a.memberId !== myId);

  const handleNudge = (chore: Chore) => {
    nudgeChore.mutate(chore.id, {
      onSuccess: () => {
        notifySuccess();
        setNotice(t("chores.nudgeSent"));
      },
      onError: () => setNotice(t("chores.nudgeFailed")),
    });
  };

  const handleTapChore = (chore: Chore) => {
    if (selectMode.isSelectMode) {
      selectMode.toggleItem(chore.id);
      return;
    }
    setEditingChore(chore);
  };

  const handleCloseModal = () => {
    setShowForm(false);
    setEditingChore(null);
  };

  const isModalVisible = showForm || editingChore !== null;

  const renderItem = ({ item, section }: { item: Chore; section: { title: string } }) => {
    const isToday = section.title === t("chores.dueToday");
    const hasInlineActions = isToday && !isBreakActive;

    return (
      <SwipeableListItem
        onDelete={() => handleDelete(item.id)}
        onPress={hasInlineActions ? undefined : () => handleTapChore(item)}
        deleteConfirmTitle={t("chores.deleteChore")}
        deleteConfirmMessage={t("chores.deleteConfirm")}
      >
        {(row) => (
        <View
          style={{
            backgroundColor: colors.card,
            borderRadius: 16,
            padding: 16,
            marginBottom: 12,
            borderWidth: 1,
            borderColor: isToday ? colors.primary + "40" : colors.border,
          }}
        >
          <Pressable
            onPress={() => handleTapChore(item)}
            accessibilityRole="button"
            accessibilityLabel={`${t("common.edit", "Edit")}: ${item.title}, ${formatSchedule(item, t)}`}
            {...row}
            style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}
          >
            <Text style={{ fontSize: 18, fontWeight: "600", color: colors.text, flex: 1 }}>
              {item.title}
            </Text>
            <View
              style={{
                backgroundColor: frequencyColors[item.frequency] ?? colors.muted,
                paddingHorizontal: 10,
                paddingVertical: 4,
                borderRadius: 12,
              }}
            >
              <Text style={{ color: frequencyColors[item.frequency] ? "#fff" : colors.text, fontSize: 12, fontWeight: "600" }}>
                {formatSchedule(item, t)}
              </Text>
            </View>
          </Pressable>

          {item.assignments && item.assignments.length > 0 && (
            <View style={{ flexDirection: "row", alignItems: "center", marginTop: 8, flexWrap: "wrap" }}>
              {item.currentAssignee ? (
                <>
                  <Text style={{ fontSize: 14, color: colors.primary, fontWeight: "600" }}>
                    {personName(item.currentAssignee.id, members, item.currentAssignee.displayName ?? t("common.member", "Member"))}
                  </Text>
                  <Text style={{ fontSize: 14, color: colors.textSecondary }}>{t("chores.turn")}</Text>
                  <Text style={{ fontSize: 12, color: colors.textSecondary, marginLeft: 6 }}>
                    {item.currentSwap ? t("chorePlanning.swappedTurn") : t("chores.rotating")}
                  </Text>
                </>
              ) : (
                <Text style={{ fontSize: 14, color: colors.textSecondary }}>
                  {t("chores.assignedTo", { names: item.assignments.map((a) => (a as { member?: { displayName?: string } }).member?.displayName ?? t("common.member", "Member")).join(", ") })}
                </Text>
              )}
            </View>
          )}

          {!isToday && canSwap(item) && (
            <Pressable
              onPress={() => setSwapDraft({ choreId: item.id, mode: "give" })}
              accessibilityRole="button"
              accessibilityLabel={`${t("chorePlanning.swapTitle")}: ${item.title}`}
              style={{ flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", minHeight: 44 }}
            >
              <ArrowLeftRight size={16} color={colors.primary} />
              <Text style={{ fontSize: 14, color: colors.primary, fontWeight: "600" }}>{t("chorePlanning.swapTitle")}</Text>
            </Pressable>
          )}

          {!isToday && item.lastDone && (
            <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 4 }}>
              {t("chores.lastDone")}: {new Date(item.lastDone).toLocaleDateString(i18n.language)}
            </Text>
          )}

          {isToday && !isBreakActive && (
            <View style={{ flexDirection: "row", gap: 8, marginTop: 12 }}>
              <TouchableOpacity
                onPress={() => handleComplete(item)}
                accessibilityRole="button"
                accessibilityLabel={`${t("chores.markDone")}: ${item.title}`}
                style={{
                  flex: 1,
                  backgroundColor: colors.success,
                  borderRadius: 8,
                  padding: 10,
                  alignItems: "center",
                }}
              >
                <Text style={{ color: colors.primaryForeground, fontWeight: "600" }}>{t("chores.markDone")}</Text>
              </TouchableOpacity>
              {canSwap(item) && (
                <TouchableOpacity
                  onPress={() => setSwapDraft({ choreId: item.id, mode: "give" })}
                  accessibilityRole="button"
                  accessibilityLabel={`${t("chorePlanning.swapTitle")}: ${item.title}`}
                  style={{
                    backgroundColor: colors.muted,
                    borderRadius: 8,
                    padding: 10,
                    minWidth: 44,
                    minHeight: 44,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <ArrowLeftRight size={18} color={colors.textSecondary} />
                </TouchableOpacity>
              )}
              {canNudge(item) && (
                <TouchableOpacity
                  onPress={() => handleNudge(item)}
                  disabled={nudgeChore.isPending}
                  accessibilityRole="button"
                  accessibilityLabel={`${t("chores.nudge", "Send a reminder")}: ${item.title}`}
                  style={{
                    backgroundColor: colors.muted,
                    borderRadius: 8,
                    padding: 10,
                    minWidth: 44,
                    minHeight: 44,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Bell size={18} color={colors.textSecondary} />
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>
        )}
      </SwipeableListItem>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <HelpButton />
              <Pressable
                onPress={() => setShowForm(true)}
                accessibilityRole="button"
                accessibilityLabel={t("chores.addChore", "Add chore")}
                accessibilityHint={t("chores.addHint", "Opens the add chore form")}
                style={({ pressed }) => ({ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.5 : 1 })}
              >
                <Plus size={24} color={colors.primary} />
              </Pressable>
            </View>
          ),
        }}
      />

      <SelectModeBar
        isSelectMode={selectMode.isSelectMode}
        selectedCount={selectMode.selectedCount}
        onToggleSelectMode={selectMode.toggleSelectMode}
        onSelectAll={() => selectMode.selectAll(allChores.map((c) => c.id))}
        onDeleteSelected={() => selectMode.deleteSelected((id) => deleteChore.mutate(id))}
        onCancel={selectMode.clearSelection}
        totalCount={allChores.length}
      />

      {/* Break Mode Banner */}
      {isBreakActive && (
        <View style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          backgroundColor: colors.calendarChore + "12",
          borderRadius: 16,
          padding: 16,
          marginHorizontal: 16,
          marginBottom: 8,
        }}>
          <View style={{
            width: 40,
            height: 40,
            borderRadius: 12,
            backgroundColor: colors.calendarChore + "20",
            alignItems: "center",
            justifyContent: "center",
          }}>
            <PauseCircle size={22} color={colors.calendarChore} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 15, fontWeight: "700", color: colors.calendarChore }}>{t("chores.breakMode")}</Text>
            <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 1 }}>
              {breakModeData?.breakMode?.end ? t("chores.choresPausedUntil", { date: new Date(breakModeData.breakMode.end).toLocaleDateString(i18n.language) }) : t("chores.choresPausedIndefinitely")}
            </Text>
          </View>
        </View>
      )}

      {/* Analytics toggle */}
      <TouchableOpacity
        onPress={() => setShowAnalytics(!showAnalytics)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ expanded: showAnalytics }}
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 6,
          marginHorizontal: 16,
          marginBottom: 8,
          paddingVertical: 10,
          borderRadius: 12,
          backgroundColor: showAnalytics ? colors.primary + "10" : colors.muted,
        }}
      >
        <Text style={{ fontSize: 13, color: showAnalytics ? colors.primary : colors.textSecondary, fontWeight: "600" }}>
          {showAnalytics ? t("chores.hideAnalytics") : t("chores.showAnalytics")}
        </Text>
      </TouchableOpacity>

      {showAnalytics && (
        <>
          <ChoreAnalytics />
          <Leaderboard />
        </>
      )}

      <SectionList keyboardShouldPersistTaps="handled"
        sections={sections}
        ListHeaderComponent={
          allChores.length > 0 ? (
            <View>
              {notice && (
                <View
                  accessibilityLiveRegion="polite"
                  style={{ flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: colors.success + "18", borderRadius: 12, paddingLeft: 12, marginBottom: 12 }}
                >
                  <Text style={{ flex: 1, color: colors.text, fontSize: 14, paddingVertical: 10 }}>{notice}</Text>
                  <Pressable
                    onPress={() => setNotice(null)}
                    accessibilityRole="button"
                    accessibilityLabel={t("common.close", "Close")}
                    style={{ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" }}
                  >
                    <X size={16} color={colors.textSecondary} />
                  </Pressable>
                </View>
              )}
              <ChoreSwapList chores={allChores} members={members} />
              <ChoreWorkloadCard
                chores={allChores}
                members={members}
                myId={myId}
                onSuggestSwap={(s) => setSwapDraft({
                  choreId: s.choreId,
                  mode: s.mode,
                  date: s.date,
                  fromMemberId: s.fromMemberId,
                  toMemberId: s.toMemberId,
                })}
              />
            </View>
          ) : null
        }
        renderItem={renderItem}
        renderSectionHeader={({ section }: { section: { title: string; data: Chore[] } }) => (
          <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 6, backgroundColor: colors.background }}>
            <Text accessibilityRole="header" style={{ fontSize: 13, fontWeight: "600", color: colors.textSecondary, letterSpacing: 0.5 }}>
              {upperForLocale(section.title)}
              {section.title === t("chores.dueToday") && (
                <Text style={{ color: colors.primary }}> ({section.data.length})</Text>
              )}
            </Text>
          </View>
        )}
        keyExtractor={(item: Chore, index: number) => item.id + index}
        contentContainerStyle={{ padding: 16, paddingTop: 0 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />
        }
        ListEmptyComponent={
          <ListEmpty
            loading={isLoading}
            error={!data && error}
            onRetry={() => refetch()}
            title={t("chores.empty")}
            description={t("chores.emptyDescription", "Add recurring tasks like cleaning or taking out the trash. Wohnly rotates them fairly between members.")}
            actionLabel={t("chores.addChore", "Add chore")}
            onAction={() => setShowForm(true)}
          />
        }
        stickySectionHeadersEnabled={false}
      />
      {!isModalVisible && !selectMode.isSelectMode && <AdBanner />}

      <ChoreSwapSheet
        draft={swapDraft}
        onClose={() => setSwapDraft(null)}
        onSent={(name) => {
          setSwapDraft(null);
          setNotice(t("chorePlanning.requestSent", { name }));
        }}
        chores={allChores}
        members={members}
        myId={myId}
      />

      <LastSpareDialog
        itemName={lastSpareChore?.restockName ?? null}
        busy={completeChore.isPending}
        onAnswer={(lastSpare) => lastSpareChore && void finishChore(lastSpareChore, lastSpare)}
        onCancel={() => setLastSpareChore(null)}
      />

      <AppModal visible={isModalVisible} animationType="slide" presentationStyle="pageSheet" onRequestClose={handleCloseModal}>
        <View style={{ flex: 1, backgroundColor: colors.background }}>
          <AddChoreForm
            editItem={editingChore ?? undefined}
            onSuccess={handleCloseModal}
            onCancel={handleCloseModal}
          />
        </View>
      </AppModal>
    </View>
  );
}
