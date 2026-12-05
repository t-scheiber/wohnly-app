import { useEffect, useState } from "react";
import { Alert, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { Stack, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { TITLE_MAX_FONT_SCALE } from "@/constants/typography";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import { useResponsiveLayout } from "@/lib/hooks/useResponsiveLayout";
import { useHousehold } from "@/lib/hooks/useHousehold";
import { useHouseholdMembers } from "@/lib/api/queries";
import {
  clearDeletedHouseholdState,
  useCancelHouseholdDeletion,
  useDeletionStatus,
  useRequestHouseholdDeletion,
  useVoteHouseholdDeletion,
} from "@/lib/api/queries-household";
import {
  deletionView,
  isFinalApproval,
  memberVote,
  type DeletionRequestDto,
} from "@/lib/household/deletion";
import { normaliseRole } from "@/lib/household/roles";
import { confirmAction } from "@/lib/utils/confirm";

/**
 * Deleting a household needs every member's approval
 * (apps/api/src/routes/deletion.ts). An owner asks, the others agree or say
 * no, and the last approval deletes the household and all its shared data.
 */
export default function DeleteHouseholdScreen() {
  const { t, i18n } = useTranslation();
  const colors = Colors[useColorScheme() ?? "light"];
  const router = useRouter();
  const qc = useQueryClient();
  const { screenPadding, titleFontSize } = useResponsiveLayout();

  const household = useHousehold();
  const members = useHouseholdMembers();
  const status = useDeletionStatus({ enabled: !!household.data?.hasHousehold });
  const requestDeletion = useRequestHouseholdDeletion();
  const vote = useVoteHouseholdDeletion();
  const cancel = useCancelHouseholdDeletion();

  // Name of a household this device saw being deleted. Kept locally because
  // the household query forgets the name once the cleanup refetches it.
  const [deletedName, setDeletedName] = useState<string | null>(null);
  const goneOnServer = !!status.data?.householdGone && !!household.data?.hasHousehold;
  if (goneOnServer && deletedName === null) {
    setDeletedName(household.data?.name ?? "");
  }
  useEffect(() => {
    if (goneOnServer) void clearDeletedHouseholdState(qc);
  }, [goneOnServer, qc]);

  const householdName = deletedName ?? household.data?.name ?? "";
  const goHome = () => router.replace("/(app)/(dashboard)");

  const showError = (err: unknown, fallback: string) => {
    const message = err instanceof Error && err.message ? err.message : fallback;
    if (Platform.OS === "web") window.alert(message);
    else Alert.alert(t("common.errorTitle", "Error"), message);
  };

  const onDeleted = () => {
    setDeletedName(household.data?.name ?? "");
    void clearDeletedHouseholdState(qc);
  };

  const header = (
    <Stack.Screen
      options={{
        headerShown: true,
        title: t("deleteHousehold.title", "Delete household"),
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
      }}
    />
  );

  const page = (children: React.ReactNode) => (
    <>
      {header}
      <ScrollView
        keyboardShouldPersistTaps="handled"
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={{
          padding: screenPadding,
          maxWidth: 600,
          alignSelf: "center",
          width: "100%",
          gap: 16,
        }}
      >
        {children}
      </ScrollView>
    </>
  );

  const heading = (text: string, color = colors.text) => (
    <Text
      maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE}
      accessibilityRole="header"
      style={{ fontSize: titleFontSize, fontWeight: "bold", color }}
    >
      {text}
    </Text>
  );

  const body = (text: string) => (
    <Text style={{ fontSize: 16, lineHeight: 24, color: colors.textSecondary }}>{text}</Text>
  );

  const formatDate = (iso: string) => new Date(iso).toLocaleDateString(i18n.language);

  // ── Deleted ──
  if (deletedName !== null) {
    return page(
      <>
        {heading(t("deleteHousehold.deletedTitle", "Household deleted"))}
        {body(
          t("deleteHousehold.deletedBody", {
            defaultValue: "{{household}} and everything shared in it have been deleted. You can create a new household or join another one.",
            household: householdName || t("deleteHousehold.thisHousehold", "This household"),
          }),
        )}
        <Button onPress={goHome}>{t("join.goHome", "Go to home")}</Button>
      </>,
    );
  }

  if (household.isLoading || members.isLoading || (household.data?.hasHousehold && status.isLoading)) {
    return (
      <>
        {header}
        <Spinner fullScreen />
      </>
    );
  }

  if (!household.data?.hasHousehold) {
    return page(
      <>
        {heading(t("deleteHousehold.noHouseholdTitle", "No household"))}
        {body(t("deleteHousehold.noHouseholdBody", "You're not in a household right now."))}
        <Button onPress={goHome}>{t("join.goHome", "Go to home")}</Button>
      </>,
    );
  }

  if (status.isError || members.isError) {
    return page(
      <>
        {heading(t("deleteHousehold.title", "Delete household"))}
        {body(t("deleteHousehold.loadFailed", "The deletion status could not be loaded. Check your connection and try again."))}
        <Button
          variant="outline"
          onPress={() => {
            void status.refetch();
            void members.refetch();
          }}
        >
          {t("common.retry")}
        </Button>
      </>,
    );
  }

  const memberList = members.data?.members ?? [];
  const me = memberList.find((m) => m.isCurrentUser);
  // The shared MemberRole type is out of date; the API sends OWNER or MEMBER.
  const isOwner = normaliseRole(me?.role as string | undefined) === "OWNER";
  const isSolo = memberList.length <= 1;
  const view = deletionView(status.data?.deletionRequest, {
    memberId: me?.id,
    userId: members.data?.currentUserId,
  });
  const nameOf = (m: (typeof memberList)[number]) =>
    m.nickname || m.displayName || m.email || t("common.unknown", "Unknown");

  const voteList = (request: DeletionRequestDto) => (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      {memberList.map((m, i) => {
        const state = memberVote(request, m.id);
        const label =
          state === "approved"
            ? t("deleteHousehold.voteApproved", "Agreed")
            : state === "rejected"
              ? t("deleteHousehold.voteRejected", "Said no")
              : t("deleteHousehold.voteWaiting", "Waiting");
        const color =
          state === "approved" ? colors.success : state === "rejected" ? colors.destructive : colors.textSecondary;
        return (
          <View
            key={m.id}
            accessible
            accessibilityLabel={`${nameOf(m)}, ${label}`}
            style={[
              styles.row,
              i < memberList.length - 1 && { borderBottomWidth: 1, borderBottomColor: colors.border },
            ]}
          >
            <Text style={{ flex: 1, fontSize: 16, color: colors.text }}>
              {nameOf(m)}
              {m.isCurrentUser ? ` ${t("access.screen.you")}` : ""}
            </Text>
            <Text style={{ fontSize: 14, fontWeight: "600", color }}>{label}</Text>
          </View>
        );
      })}
    </View>
  );

  // ── Expired ──
  if (view.kind === "expired") {
    return page(
      <>
        {heading(t("deleteHousehold.expiredTitle", "Request ran out"))}
        {body(
          t("deleteHousehold.expiredBody", {
            defaultValue: "The request to delete {{household}} ran out on {{date}} before everyone agreed. Nothing was deleted.",
            household: householdName,
            date: formatDate(view.request.expiresAt),
          }),
        )}
        <Button
          variant="outline"
          loading={cancel.isPending}
          onPress={() =>
            cancel.mutate(undefined, {
              onError: (err) => showError(err, t("deleteHousehold.actionFailed", "That didn't work. Try again.")),
            })
          }
        >
          {t("deleteHousehold.clearExpired", "Clear request")}
        </Button>
      </>,
    );
  }

  // ── Someone asked; my answer is needed ──
  if (view.kind === "needsMyVote") {
    const requester = memberList.find((m) => m.userId === view.request.requestedBy);
    const requesterName = requester ? nameOf(requester) : t("access.approve.unknownUser");
    const final = isFinalApproval(view.request);
    const busy = vote.isPending;

    const agree = () =>
      confirmAction(
        t("deleteHousehold.confirmTitle", { defaultValue: "Delete {{household}}?", household: householdName }),
        final
          ? t("deleteHousehold.confirmFinal", "You're the last one to agree. The household and everything shared in it are deleted right away. This can't be undone.")
          : t("deleteHousehold.confirmAgree", "The household and everything shared in it are deleted as soon as everyone agrees. This can't be undone."),
        () =>
          vote.mutate(
            { deletionRequestId: view.request.id, approve: true },
            {
              onSuccess: (res) => {
                if (res.status === "completed") onDeleted();
              },
              onError: (err) => showError(err, t("deleteHousehold.actionFailed", "That didn't work. Try again.")),
            },
          ),
        { confirmLabel: t("deleteHousehold.agree", "Agree to delete") },
      );

    const keep = () =>
      vote.mutate(
        { deletionRequestId: view.request.id, approve: false },
        { onError: (err) => showError(err, t("deleteHousehold.actionFailed", "That didn't work. Try again.")) },
      );

    return page(
      <>
        {heading(
          t("deleteHousehold.voteTitle", { defaultValue: "Delete {{household}}?", household: householdName }),
          colors.destructive,
        )}
        {body(
          t("deleteHousehold.voteBody", {
            defaultValue: "{{name}} asked to delete this household. That removes its lists, chores, expenses, events and subscriptions for everyone, including personal lists. It only happens if every member agrees. If you say no, the request ends.",
            name: requesterName,
          }),
        )}
        {body(
          t("deleteHousehold.expiresOn", {
            defaultValue: "The request runs out on {{date}}.",
            date: formatDate(view.request.expiresAt),
          }),
        )}
        {voteList(view.request)}
        <Button variant="destructive" onPress={agree} disabled={busy} loading={busy && vote.variables?.approve === true}>
          {t("deleteHousehold.agree", "Agree to delete")}
        </Button>
        <Button variant="outline" onPress={keep} disabled={busy} loading={busy && vote.variables?.approve === false}>
          {t("deleteHousehold.keep", "Keep household")}
        </Button>
      </>,
    );
  }

  // ── Waiting for the others ──
  if (view.kind === "waitingOnOthers") {
    const stop = () => {
      const onError = (err: unknown) => showError(err, t("deleteHousehold.actionFailed", "That didn't work. Try again."));
      if (view.isRequester) cancel.mutate(undefined, { onError });
      else vote.mutate({ deletionRequestId: view.request.id, approve: false }, { onError });
    };
    return page(
      <>
        {heading(t("deleteHousehold.waitingTitle", "Waiting for approval"))}
        {body(
          t("deleteHousehold.waitingBody", {
            defaultValue: "{{household}} is deleted once everyone agrees. {{approved}} of {{total}} people agreed so far.",
            household: householdName,
            approved: view.approved,
            total: view.total,
          }),
        )}
        {body(
          t("deleteHousehold.expiresOn", {
            defaultValue: "The request runs out on {{date}}.",
            date: formatDate(view.request.expiresAt),
          }),
        )}
        {voteList(view.request)}
        <Button variant="outline" onPress={stop} loading={cancel.isPending || vote.isPending}>
          {view.isRequester
            ? t("deleteHousehold.cancelRequest", "Cancel request")
            : t("deleteHousehold.keep", "Keep household")}
        </Button>
      </>,
    );
  }

  // ── No open request ──
  if (!isOwner) {
    return page(
      <>
        {heading(t("deleteHousehold.title", "Delete household"))}
        {body(t("deleteHousehold.ownerOnly", "Only an owner can ask to delete the household. If you want to go, you can leave it in Settings."))}
      </>,
    );
  }

  const ask = () =>
    confirmAction(
      t("deleteHousehold.confirmTitle", { defaultValue: "Delete {{household}}?", household: householdName }),
      isSolo
        ? t("deleteHousehold.confirmSolo", "You're the only member, so the household and everything in it are deleted right away. This can't be undone.")
        : t("deleteHousehold.confirmAsk", "All the other members have to agree. Once they all do, the household and everything shared in it are deleted. This can't be undone."),
      () =>
        requestDeletion.mutate(undefined, {
          onSuccess: (res) => {
            if (res.status === "completed") onDeleted();
          },
          onError: (err) => showError(err, t("deleteHousehold.actionFailed", "That didn't work. Try again.")),
        }),
      {
        confirmLabel: isSolo
          ? t("deleteHousehold.deleteNow", "Delete household")
          : t("deleteHousehold.askButton", "Ask to delete"),
      },
    );

  return page(
    <>
      {heading(
        t("deleteHousehold.askTitle", { defaultValue: "Delete {{household}}", household: householdName }),
        colors.destructive,
      )}
      {body(
        t(
          "deleteHousehold.askBody",
          "This deletes the household and everything in it for everyone: lists, chores, expenses, events and subscriptions. Personal lists kept in this household are deleted too.",
        ),
      )}
      {body(
        isSolo
          ? t("deleteHousehold.askSolo", "You're the only member, so it's deleted right away.")
          : t("deleteHousehold.askOthers", "All the other members have to agree first. The request stays open for 7 days."),
      )}
      <Button variant="destructive" onPress={ask} loading={requestDeletion.isPending}>
        {isSolo
          ? t("deleteHousehold.deleteNow", "Delete household")
          : t("deleteHousehold.askButton", "Ask to delete")}
      </Button>
    </>,
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 12, borderWidth: 1, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 48 },
});
