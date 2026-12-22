import { View, Text, TouchableOpacity } from "react-native";
import { useSettleUp, useCreateExpense, useHouseholdMembers } from "@/lib/api/queries";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTranslation } from "react-i18next";
import { Alert } from "@/lib/utils/alert";
import { confirmAction } from "@/lib/utils/confirm";
import { formatCurrency } from "@/lib/format/currency";
import { ArrowRight, Check, Handshake } from "lucide-react-native";
import {
  currentMemberId,
  memberNameMap,
  settlementText,
  settlementTitle,
  withSettlementNames,
} from "@/lib/utils/settleUpNames";

export function SettleUpCard() {
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const { t } = useTranslation();

  const { data } = useSettleUp();
  const { data: membersData } = useHouseholdMembers();
  const createExpense = useCreateExpense();

  // The settle-up endpoint only knows names stored on the membership row, so
  // people who joined without one showed as "Member". Use the members list,
  // which the rest of the app shows, and fall back to the server name.
  // Names are real names only: "Mark as paid" stores the title for everyone.
  const members = membersData?.members ?? [];
  const settlements = withSettlementNames(
    data?.settlements ?? [],
    memberNameMap(members),
    t("common.member", "Member"),
    currentMemberId(members),
  );
  const currency = data?.currency ?? "EUR";

  if (settlements.length === 0) return null;

  const handleMarkAsPaid = (settlement: (typeof settlements)[0]) => {
    const fromMember = membersData?.members?.find((m) => m.id === settlement.from);
    if (!fromMember) return;

    const save = () => createExpense.mutate({
      title: settlementTitle(settlement, t),
      amount: settlement.amount,
      currency,
      category: "other",
      paidById: fromMember.userId,
      splitType: "fixed",
      splits: [{ memberId: settlement.to, amount: settlement.amount }],
      date: new Date().toISOString(),
    }, { onError: () => Alert.alert(t("common.error"), t("common.saveFailed")) });
    // This only writes it down. No money moves, and everyone sees the entry.
    confirmAction(
      settlementText("line", settlement, formatCurrency(settlement.amount, currency), t),
      t("expenses.settleConfirm"),
      save,
      { confirmLabel: t("expenses.settleConfirmButton"), destructive: false },
    );
  };

  const totalToSettle = settlements.reduce((sum, s) => sum + s.amount, 0);

  return (
    <View
      style={{
        marginHorizontal: 16,
        marginBottom: 12,
        borderRadius: 20,
        overflow: "hidden",
      }}
    >
      {/* Header with gradient-like feel */}
      <View style={{
        backgroundColor: colors.accent,
        paddingHorizontal: 20,
        paddingVertical: 16,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
      }}>
        <View style={{
          width: 40,
          height: 40,
          borderRadius: 12,
          backgroundColor: "rgba(255,255,255,0.2)",
          alignItems: "center",
          justifyContent: "center",
        }}>
          <Handshake size={22} color={colors.accentForeground} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 17, fontWeight: "700", color: colors.accentForeground }}>
            {t("expenses.settleUp", "Settle Up")}
          </Text>
          <Text style={{ fontSize: 12, color: colors.accentForeground, marginTop: 1 }}>
            {t("expenses.settlePayments", {
              defaultValue_one: "{{count}} payment to settle {{amount}}",
              defaultValue_other: "{{count}} payments to settle {{amount}}",
              count: settlements.length,
              amount: formatCurrency(totalToSettle, currency),
            })}
          </Text>
        </View>
      </View>

      {/* Settlement rows */}
      <View style={{
        backgroundColor: colors.card,
        borderWidth: 1,
        borderTopWidth: 0,
        borderColor: colors.border,
        borderBottomLeftRadius: 20,
        borderBottomRightRadius: 20,
      }}>
        {settlements.map((s, i) => (
          <View
            key={i}
            style={{
              flexDirection: "row",
              alignItems: "center",
              paddingVertical: 14,
              paddingHorizontal: 20,
              borderTopWidth: i > 0 ? 1 : 0,
              borderTopColor: colors.border,
            }}
          >
            {/* Flow: from → to. Read as one sentence so VoiceOver doesn't say "right arrow" or the initials. */}
            <View
              accessible
              accessibilityLabel={settlementText("a11y", s, formatCurrency(s.amount, currency), t)}
              style={{ flex: 1, minWidth: 0, gap: 4, marginRight: 8 }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <View style={{
                  width: 28,
                  height: 28,
                  borderRadius: 14,
                  backgroundColor: colors.accent + "15",
                  alignItems: "center",
                  justifyContent: "center",
                }}>
                  <Text style={{ fontSize: 12, fontWeight: "800", color: colors.accent }}>
                    {(s.fromName ?? "?")[0]?.toUpperCase()}
                  </Text>
                </View>
                <ArrowRight size={12} color={colors.textSecondary} />
                <View style={{
                  width: 28,
                  height: 28,
                  borderRadius: 14,
                  backgroundColor: colors.success + "15",
                  alignItems: "center",
                  justifyContent: "center",
                }}>
                  <Text style={{ fontSize: 12, fontWeight: "800", color: colors.success }}>
                    {(s.toName ?? "?")[0]?.toUpperCase()}
                  </Text>
                </View>
              </View>
              <Text style={{ fontSize: 13, color: colors.textSecondary }}>
                {settlementText("line", s, formatCurrency(s.amount, currency), t)}
              </Text>
            </View>

            {/* Amount + action */}
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Text
                accessibilityElementsHidden
                importantForAccessibility="no"
                style={{ fontSize: 17, fontWeight: "800", color: colors.text, letterSpacing: -0.5 }}
              >
                {formatCurrency(s.amount, currency)}
              </Text>
              <TouchableOpacity
                onPress={() => handleMarkAsPaid(s)}
                disabled={createExpense.isPending}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={settlementText("markPaid", s, formatCurrency(s.amount, currency), t)}
                style={{
                  backgroundColor: colors.success,
                  borderRadius: 10,
                  paddingHorizontal: 12,
                  minHeight: 44,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 4,
                }}
              >
                <Check size={14} color={colors.primaryForeground} strokeWidth={3} />
                <Text style={{ fontSize: 12, fontWeight: "700", color: colors.primaryForeground }}>
                  {t("expenses.markAsPaid", "Paid")}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}
