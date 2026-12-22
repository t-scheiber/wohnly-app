import { useMemo, useState } from "react";
import { View, Text, TextInput, TouchableOpacity } from "react-native";
import { Alert } from "@/lib/utils/alert";
import { useTranslation } from "react-i18next";
import type { Expense, ExpenseCredit } from "@wohnly/shared";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { DatePicker } from "../ui/DatePicker";
import { KeyboardAwareScrollView } from "../ui/KeyboardAware";
import { MemberChoice } from "./MemberChoice";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { CONTROL_MAX_FONT_SCALE } from "@/constants/typography";
import { formatCurrency } from "@/lib/format/currency";
import { useHouseholdMembers } from "@/lib/api/queries";
import { useCreateRefund, useDeleteCredit, useRefundable, useUpdateCredit } from "@/lib/api/queries-finance";
import { confirmAction } from "@/lib/utils/confirm";
import { newClientRequestId, parseCents, refundPreview } from "@/lib/utils/savedSplit";

type Mode = "proportional" | "member" | "custom";

interface RefundFormProps {
  expense: Expense;
  /** Edit this refund instead of recording a new one. */
  editCredit?: ExpenseCredit;
  onDone: () => void;
}

/**
 * Record money back for a purchase: a returned item, a partial refund, or one
 * person's item from a shared receipt. The purchase itself stays unchanged.
 */
export function RefundForm({ expense, editCredit, onDone }: RefundFormProps) {
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const { t } = useTranslation();
  const { data: membersData } = useHouseholdMembers();
  const { data: info, isLoading } = useRefundable(expense.id);
  const createRefund = useCreateRefund();
  const updateCredit = useUpdateCredit();
  const deleteCredit = useDeleteCredit();
  // One id per form: a retry after a dropped connection can't post twice.
  const [clientRequestId] = useState(newClientRequestId);
  const currency = expense.currency || "EUR";

  const members = membersData?.members ?? [];
  const nameOf = (memberId: string) => {
    const m = members.find((x) => x.id === memberId);
    return m?.nickname || m?.displayName || m?.email || t("common.member", "Member");
  };

  const payer = members.find((m) => m.userId === expense.paidById);
  const currentMember = members.find((m) => m.isCurrentUser);
  const [amount, setAmount] = useState(editCredit ? Number(editCredit.amount).toFixed(2) : "");
  const [title, setTitle] = useState(editCredit?.title ?? t("refunds.defaultTitle", { defaultValue: "Refund: {{title}}", title: expense.title }));
  const [note, setNote] = useState(editCredit?.description ?? "");
  const [date, setDate] = useState<Date>(editCredit ? new Date(editCredit.date) : new Date());
  const [receiverUserId, setReceiverUserId] = useState<string | undefined>(editCredit?.receivedById);
  const receivedBy = receiverUserId ?? payer?.userId ?? currentMember?.userId;
  const [mode, setMode] = useState<Mode>(
    editCredit?.splitType === "member" || editCredit?.splitType === "custom" ? editCredit.splitType : "proportional",
  );
  const [memberId, setMemberId] = useState<string | undefined>(editCredit?.splitType === "member" ? editCredit.splits[0]?.memberId : undefined);
  const [custom, setCustom] = useState<Record<string, string>>(() =>
    Object.fromEntries((editCredit?.splits ?? []).map((s) => [s.memberId, Number(s.amount).toFixed(2)])),
  );
  const [error, setError] = useState<string | undefined>();

  // What's left per person and in total. When editing, this refund's own
  // amounts count as available again.
  const remaining = useMemo(() => {
    const own = new Map((editCredit?.splits ?? []).map((s) => [s.memberId, Math.round(Number(s.amount) * 100)]));
    const rows = (info?.perMember ?? []).map((s) => ({ memberId: s.memberId, cents: Math.round(Number(s.amount) * 100) + (own.get(s.memberId) ?? 0) }));
    const total = Math.round(Number(info?.refundable ?? 0) * 100) + (editCredit ? Math.round(Number(editCredit.amount) * 100) : 0);
    return { rows, total };
  }, [info, editCredit]);

  const amountCents = parseCents(amount) ?? 0;
  const preview = refundPreview(amountCents, remaining.rows, mode, memberId);
  const customCents = Object.fromEntries(Object.entries(custom).map(([id, v]) => [id, parseCents(v)]));
  const customTotal = Object.values(customCents).reduce<number>((s, v) => s + (v ?? 0), 0);

  const validate = (): string | undefined => {
    if (!title.trim()) return t("expenses.enterTitle", "Please enter a title");
    if (parseCents(amount) === null || amountCents <= 0) return t("expenses.invalidAmount", "Please enter a valid amount");
    if (amountCents > remaining.total) {
      return t("refunds.tooMuch", { defaultValue: "Only {{amount}} of this purchase is left to refund.", amount: formatCurrency(remaining.total / 100, currency) });
    }
    if (mode === "member") {
      if (!memberId) return t("refunds.pickPerson", "Choose whose item was returned.");
      const left = remaining.rows.find((r) => r.memberId === memberId)?.cents ?? 0;
      if (amountCents > left) {
        return t("refunds.personTooMuch", { defaultValue: "{{name}} has only {{amount}} of this purchase left.", name: nameOf(memberId), amount: formatCurrency(left / 100, currency) });
      }
    }
    if (mode === "custom") {
      if (Object.values(customCents).some((v) => v === null)) return t("financeSplit.errorInvalid", "Check the numbers. Use at most two decimals.");
      for (const r of remaining.rows) {
        if ((customCents[r.memberId] ?? 0) > r.cents) {
          return t("refunds.personTooMuch", { defaultValue: "{{name}} has only {{amount}} of this purchase left.", name: nameOf(r.memberId), amount: formatCurrency(r.cents / 100, currency) });
        }
      }
      if (customTotal !== amountCents) {
        return t("refunds.customMismatch", { defaultValue: "The parts add up to {{parts}}, not {{total}}.", parts: formatCurrency(customTotal / 100, currency), total: formatCurrency(amountCents / 100, currency) });
      }
    }
    return undefined;
  };

  const handleSave = async () => {
    const problem = validate();
    setError(problem);
    if (problem) return;
    const body = {
      amount: amountCents / 100,
      title: title.trim(),
      description: note.trim() || null,
      date: date.toISOString(),
      receivedById: receivedBy,
      mode,
      ...(mode === "member" && { memberId }),
      ...(mode === "custom" && {
        splits: Object.entries(customCents).filter(([, v]) => (v ?? 0) > 0).map(([id, v]) => ({ memberId: id, amount: (v as number) / 100 })),
      }),
    };
    try {
      if (editCredit) await updateCredit.mutateAsync({ id: editCredit.id, ...body });
      else await createRefund.mutateAsync({ expenseId: expense.id, clientRequestId, ...body });
      onDone();
    } catch (err) {
      Alert.alert(t("common.errorTitle", "Error"), err instanceof Error ? err.message : t("refunds.saveFailed", "Couldn't save the refund."));
    }
  };

  const handleDelete = () => {
    if (!editCredit) return;
    confirmAction(t("refunds.deleteTitle", "Delete refund"), t("refunds.deleteMessage", "Balances go back to how they were before this refund."), async () => {
      await deleteCredit.mutateAsync(editCredit.id);
      onDone();
    });
  };

  const modeLabels: Record<Mode, string> = {
    proportional: t("refunds.modeEveryone", "Everyone's share"),
    member: t("refunds.modeOne", "One person's item"),
    custom: t("expenses.splitCustom", "Custom"),
  };

  const receiverChoices = members.map((m) => ({ id: m.userId, name: m.nickname || m.displayName || m.email || t("common.member", "Member") }));
  const peopleWithShare = remaining.rows.map((r) => ({ id: r.memberId, name: nameOf(r.memberId), hint: formatCurrency(r.cents / 100, currency) }));

  return (
    <KeyboardAwareScrollView contentContainerStyle={{ padding: 16, gap: 4 }}>
      <Text accessibilityRole="header" style={{ fontSize: 20, fontWeight: "bold", color: colors.text, marginBottom: 4 }}>
        {editCredit ? t("refunds.editTitle", "Edit refund") : t("refunds.addTitle", "Record a refund")}
      </Text>
      <Text style={{ fontSize: 14, color: colors.textSecondary, marginBottom: 12 }}>
        {t("refunds.forPurchase", { defaultValue: "For {{title}}, {{amount}}. The purchase itself stays as it is.", title: expense.title, amount: formatCurrency(expense.amount, currency) })}
      </Text>

      <Input
        label={t("refunds.amountLabel", "Amount refunded")}
        placeholder="0.00"
        value={amount}
        onChangeText={setAmount}
        keyboardType="decimal-pad"
        style={{ fontSize: 24, fontWeight: "600" }}
      />
      {!isLoading && (
        <TouchableOpacity
          onPress={() => setAmount((remaining.total / 100).toFixed(2))}
          accessibilityRole="button"
          style={{ alignSelf: "flex-start", minHeight: 44, justifyContent: "center", marginTop: -4, marginBottom: 8 }}
        >
          <Text style={{ color: colors.primary, fontWeight: "600", fontSize: 14 }}>
            {t("refunds.leftToRefund", { defaultValue: "{{amount}} left to refund. Use all of it", amount: formatCurrency(remaining.total / 100, currency) })}
          </Text>
        </TouchableOpacity>
      )}

      <MemberChoice
        label={t("refunds.receivedBy", "Who got the money back?")}
        members={receiverChoices}
        selectedId={receivedBy}
        onSelect={setReceiverUserId}
      />

      <Text style={{ fontSize: 14, fontWeight: "500", color: colors.text, marginBottom: 6 }}>
        {t("refunds.whoseShare", "Whose share goes down?")}
      </Text>
      <View style={{ flexDirection: "row", gap: 6, marginBottom: 10 }} accessibilityRole="radiogroup">
        {(["proportional", "member", "custom"] as const).map((m) => (
          <TouchableOpacity
            key={m}
            onPress={() => setMode(m)}
            accessibilityRole="radio"
            accessibilityState={{ selected: mode === m, checked: mode === m }}
            style={{ flex: 1, minHeight: 44, paddingHorizontal: 4, borderRadius: 8, backgroundColor: mode === m ? colors.primary : colors.muted, alignItems: "center", justifyContent: "center" }}
          >
            <Text numberOfLines={2} maxFontSizeMultiplier={CONTROL_MAX_FONT_SCALE} style={{ textAlign: "center", color: mode === m ? colors.primaryForeground : colors.text, fontWeight: "600", fontSize: 12 }}>
              {modeLabels[m]}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {mode === "member" && (
        <MemberChoice
          label={t("refunds.whoseItem", "Whose item was it?")}
          members={peopleWithShare}
          selectedId={memberId}
          onSelect={setMemberId}
        />
      )}

      <View style={{ backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: error ? colors.destructive : colors.border, padding: 14, marginBottom: 12 }}>
        <Text style={{ fontSize: 14, fontWeight: "600", color: colors.text, marginBottom: 8 }}>
          {t("refunds.shareGoesDown", "Share goes down by")}
        </Text>
        {remaining.rows.map((r) => (
          <View key={r.memberId} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 36, marginBottom: 4 }}>
            <Text style={{ flex: 1, fontSize: 15, color: colors.text }} numberOfLines={1}>{nameOf(r.memberId)}</Text>
            {mode === "custom" ? (
              <TextInput
                value={custom[r.memberId] ?? ""}
                onChangeText={(v) => setCustom((prev) => ({ ...prev, [r.memberId]: v }))}
                keyboardType="decimal-pad"
                placeholder="0.00"
                placeholderTextColor={colors.textSecondary}
                accessibilityLabel={t("expenses.amountFor", { defaultValue: "Amount for {{name}}", name: nameOf(r.memberId) })}
                style={{ backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 10, minHeight: 44, width: 90, textAlign: "right", fontSize: 16, fontWeight: "600", color: colors.text }}
              />
            ) : (
              <Text style={{ fontSize: 15, fontWeight: "600", color: colors.success }}>
                {formatCurrency((preview.get(r.memberId) ?? 0) / 100, currency)}
              </Text>
            )}
            <Text style={{ fontSize: 12, color: colors.textSecondary, minWidth: 80, textAlign: "right" }}>
              {t("refunds.ofShare", { defaultValue: "of {{amount}}", amount: formatCurrency(r.cents / 100, currency) })}
            </Text>
          </View>
        ))}
        {error && (
          <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ fontSize: 13, color: colors.destructive, marginTop: 4 }}>{error}</Text>
        )}
      </View>

      <Input label={t("common.title", "Title")} value={title} onChangeText={setTitle} />
      <DatePicker label={t("expenses.date")} value={date} onChange={setDate} mode="date" />
      <Input
        label={t("common.descriptionOptional", "Description (optional)")}
        placeholder={t("common.notePlaceholder", "Add a note...")}
        value={note}
        onChangeText={setNote}
        multiline
        numberOfLines={2}
      />

      <View style={{ flexDirection: "row", gap: 12, marginTop: 8 }}>
        {editCredit ? (
          <Button variant="destructive" onPress={handleDelete} loading={deleteCredit.isPending} style={{ flex: 1 }}>
            {t("common.delete", "Delete")}
          </Button>
        ) : (
          <Button variant="ghost" onPress={onDone} style={{ flex: 1 }}>{t("common.cancel")}</Button>
        )}
        <Button onPress={handleSave} loading={createRefund.isPending || updateCredit.isPending} disabled={isLoading || (remaining.total <= 0 && !editCredit)} style={{ flex: 2 }}>
          {editCredit ? t("common.save", "Save") : t("refunds.save", "Save refund")}
        </Button>
      </View>
    </KeyboardAwareScrollView>
  );
}
