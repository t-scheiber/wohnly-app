import { useEffect } from "react";
import { StyleSheet, Text, View, type ViewStyle } from "react-native";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { Colors } from "@/constants/Colors";
import { useTheme } from "@/lib/hooks/useTheme";
import { useHousehold } from "@/lib/hooks/useHousehold";
import { useHouseholdMembers } from "@/lib/api/queries";
import { clearDeletedHouseholdState, useDeletionStatus } from "@/lib/api/queries-household";
import { deletionView } from "@/lib/household/deletion";

/**
 * Shows an open request to delete the household and links to the screen
 * where members approve or reject it. Renders nothing when there is none.
 */
export function DeletionRequestBanner({ style }: { style?: ViewStyle }) {
  const { t } = useTranslation();
  const { colorScheme } = useTheme();
  const colors = Colors[colorScheme];
  const router = useRouter();
  const qc = useQueryClient();
  const { data: household } = useHousehold();
  const { data: membersData } = useHouseholdMembers();
  const { data: status } = useDeletionStatus({ enabled: !!household?.hasHousehold });

  // The last approval may have come from someone else: the server then says
  // there is no household while this device still shows one.
  const householdGone = !!status?.householdGone && !!household?.hasHousehold;
  useEffect(() => {
    if (householdGone) void clearDeletedHouseholdState(qc);
  }, [householdGone, qc]);

  const me = membersData?.members.find((m) => m.isCurrentUser);
  const view = deletionView(status?.deletionRequest, {
    memberId: me?.id,
    userId: membersData?.currentUserId,
  });
  if (view.kind === "none") return null;

  const householdName = household?.name ?? "";
  const requester = membersData?.members.find((m) => m.userId === view.request.requestedBy);
  const requesterName =
    requester?.nickname || requester?.displayName || requester?.email || t("access.approve.unknownUser");

  let message: string;
  let action: string;
  if (view.kind === "needsMyVote") {
    message = t("deleteHousehold.bannerNeedsVote", {
      defaultValue: "{{name}} asked to delete {{household}}. Your answer is needed.",
      name: requesterName,
      household: householdName,
    });
    action = t("deleteHousehold.review", "Review request");
  } else if (view.kind === "expired") {
    message = t("deleteHousehold.bannerExpired", {
      defaultValue: "The request to delete {{household}} has run out.",
      household: householdName,
    });
    action = t("deleteHousehold.seeStatus", "See status");
  } else {
    message = t("deleteHousehold.bannerWaiting", {
      defaultValue: "Deleting {{household}} is waiting for approval. {{approved}} of {{total}} people agreed.",
      household: householdName,
      approved: view.approved,
      total: view.total,
    });
    action = t("deleteHousehold.seeStatus", "See status");
  }

  return (
    <View
      style={[
        styles.banner,
        style,
        { backgroundColor: colors.destructive + "12", borderColor: colors.destructive + "55" },
      ]}
    >
      <View style={styles.row}>
        <AlertTriangle size={20} color={colors.destructive} />
        <Text style={[styles.text, { color: colors.text }]}>{message}</Text>
      </View>
      <Button
        variant="outline"
        size="sm"
        onPress={() => router.push("/delete-household" as never)}
        style={{ alignSelf: "flex-start" }}
      >
        {action}
      </Button>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 12 },
  row: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  text: { flex: 1, fontSize: 15, lineHeight: 21 },
});
