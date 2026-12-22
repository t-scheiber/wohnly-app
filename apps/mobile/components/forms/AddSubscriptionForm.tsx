import { useMemo, useState } from "react";
import { View, Text, Switch } from "react-native";
import { Alert } from "@/lib/utils/alert";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { DatePicker } from "../ui/DatePicker";
import { useCreateSubscription, useUpdateSubscription, useHouseholdMembers } from "@/lib/api/queries";
import { SplitEditor, splitErrorMessage } from "../finances/SplitEditor";
import { billSplitFromSaved, checkBillSplit, type BillSplitState } from "@/lib/utils/savedSplit";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTranslation } from "react-i18next";
import type { Subscription } from "@wohnly/shared";
import { KeyboardAwareScrollView } from "../ui/KeyboardAware";

const frequencies = ["weekly", "biweekly", "monthly", "quarterly", "yearly"] as const;
type Frequency = (typeof frequencies)[number];

interface AddSubscriptionFormProps {
  onSuccess?: () => void;
  onCancel?: () => void;
  editItem?: Subscription;
}

export function AddSubscriptionForm({ onSuccess, onCancel, editItem }: AddSubscriptionFormProps) {
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const { t } = useTranslation();
  const frequencyLabels: Record<Frequency, string> = {
    weekly: t("subscriptions.weekly", "Weekly"),
    biweekly: t("subscriptions.biweekly", "Bi-weekly"),
    monthly: t("subscriptions.monthly", "Monthly"),
    quarterly: t("subscriptions.quarterly", "Quarterly"),
    yearly: t("subscriptions.yearly", "Yearly"),
  };

  const isEditing = !!editItem;

  const [name, setName] = useState(editItem?.name ?? "");
  const [amount, setAmount] = useState(editItem ? String(editItem.amount) : "");
  const [category, setCategory] = useState(editItem?.category ?? "");
  const [frequency, setFrequency] = useState<Frequency>(editItem?.frequency ?? "monthly");
  const [billingDate, setBillingDate] = useState<Date | undefined>(
    editItem?.billingDate ? new Date(editItem.billingDate) : undefined
  );

  const createSubscription = useCreateSubscription();
  const updateSubscription = useUpdateSubscription();
  const { data: membersData } = useHouseholdMembers();
  const members = useMemo(
    () => (membersData?.members ?? []).map((m) => ({ id: m.id, name: m.nickname || m.displayName || m.email || t("common.member", "Member") })),
    [membersData, t],
  );
  // Saved people and weights of this bill. Null until the member list loads.
  const [split, setSplit] = useState<BillSplitState | null>(null);
  const splitState = split ?? (members.length
    ? billSplitFromSaved(editItem?.splitType, editItem?.splits, members.map((m) => m.id))
    : null);
  const [includeNewMembers, setIncludeNewMembers] = useState<boolean>(
    editItem ? !!editItem.includeNewMembers : true,
  );
  const [splitError, setSplitError] = useState<string | undefined>();
  const parsedAmount = parseFloat(amount.replace(",", "."));
  const totalCents = Number.isFinite(parsedAmount) && parsedAmount > 0 ? Math.round(parsedAmount * 100) : 0;
  const updateSplit = (next: BillSplitState) => {
    setSplit(next);
    if (splitError) setSplitError(splitErrorMessage(t, checkBillSplit(next, totalCents), editItem?.currency ?? "EUR"));
  };

  const handleSubmit = async () => {
    if (!name.trim() || !amount || !category.trim()) {
      Alert.alert(t("common.errorTitle", "Error"), t("subscriptions.fillRequired", "Please fill in name, amount, and category"));
      return;
    }

    const numAmount = parseFloat(amount.replace(",", "."));
    if (isNaN(numAmount) || numAmount <= 0) {
      Alert.alert(t("common.errorTitle", "Error"), t("expenses.invalidAmount", "Please enter a valid amount"));
      return;
    }

    // Only send the split when there is more than one person to split with,
    // or the user changed it; a one-person household keeps the server default.
    const check = splitState ? checkBillSplit(splitState, Math.round(numAmount * 100)) : null;
    const sendSplit = !!check && (members.length > 1 || split !== null);
    if (sendSplit && check && !check.ok) {
      setSplitError(splitErrorMessage(t, check, editItem?.currency ?? "EUR"));
      return;
    }

    try {
      const payload = {
        name: name.trim(),
        amount: numAmount,
        frequency,
        category: category.trim(),
        billingDate: billingDate ? billingDate.toISOString() : undefined,
        ...(sendSplit && check?.ok && {
          splitType: check.payload.splitType,
          splits: check.payload.splits,
          includeNewMembers: check.payload.splitType === "equal" && includeNewMembers,
        }),
      };
      if (isEditing) {
        await updateSubscription.mutateAsync({ id: editItem.id, ...payload });
      } else {
        await createSubscription.mutateAsync(payload);
      }
      onSuccess?.();
    } catch (err: unknown) {
      Alert.alert(
        t("common.errorTitle", "Error"),
        err instanceof Error
          ? err.message
          : isEditing
            ? t("subscriptions.updateFailed", "Failed to update subscription")
            : t("subscriptions.addFailed", "Failed to add subscription"),
      );
    }
  };

  return (
    <KeyboardAwareScrollView contentContainerStyle={{ padding: 16, gap: 4 }}>
      <Text accessibilityRole="header" style={{ fontSize: 20, fontWeight: "bold", color: colors.text, marginBottom: 8 }}>
        {isEditing ? t("subscriptions.editSubscription", "Edit Subscription") : t("subscriptions.addSubscription")}
      </Text>

      <Input label={t("subscriptions.nameLabel", "Name")} placeholder={t("subscriptions.namePlaceholder", "e.g., Netflix")} value={name} onChangeText={setName} />

      <Input
        label={t("expenses.amount")}
        placeholder="0.00"
        value={amount}
        onChangeText={setAmount}
        keyboardType="decimal-pad"
        style={{ fontSize: 24, fontWeight: "600" }}
      />

      <Input label={t("expenses.category")} placeholder={t("subscriptions.categoryPlaceholder", "e.g., Streaming")} value={category} onChangeText={setCategory} />

      <Text style={{ fontSize: 14, fontWeight: "500", color: colors.text, marginBottom: 6 }}>{t("subscriptions.frequency")}</Text>
      <View style={{ flexDirection: "row", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
        {frequencies.map((f) => (
          <Button
            key={f}
            variant={frequency === f ? "primary" : "outline"}
            selected={frequency === f}
            size="sm"
            onPress={() => setFrequency(f)}
          >
            {frequencyLabels[f]}
          </Button>
        ))}
      </View>

      <DatePicker
        label={t("subscriptions.billingDateOptional")}
        value={billingDate}
        onChange={setBillingDate}
        mode="date"
        placeholder={t("expenses.selectDate")}
        optional
        onClear={() => setBillingDate(undefined)}
      />

      {members.length > 1 && splitState && (
        <>
          <SplitEditor
            members={members}
            totalCents={totalCents}
            currency={editItem?.currency ?? "EUR"}
            state={splitState}
            onChange={updateSplit}
            error={splitError}
          />
          {splitState.mode === "equal" && (
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 12 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15, color: colors.text }}>{t("financeSplit.includeNewMembers", "Add people who move in later")}</Text>
                <Text style={{ fontSize: 13, color: colors.textSecondary }}>
                  {t("financeSplit.includeNewMembersHint", "They join this bill and everyone's part is recalculated.")}
                </Text>
              </View>
              <Switch
                value={includeNewMembers}
                onValueChange={setIncludeNewMembers}
                accessibilityLabel={t("financeSplit.includeNewMembers", "Add people who move in later")}
                trackColor={{ false: colors.border, true: colors.primary }}
                thumbColor="#fff"
              />
            </View>
          )}
          {isEditing && (
            <Text style={{ fontSize: 13, color: colors.textSecondary, marginBottom: 12 }}>
              {t("financeSplit.pastUnchanged", "Changes apply from now on. Expenses you already recorded stay as they are.")}
            </Text>
          )}
        </>
      )}

      <View style={{ flexDirection: "row", gap: 12, marginTop: 8 }}>
        {onCancel && <Button variant="ghost" onPress={onCancel} style={{ flex: 1 }}>{t("common.cancel")}</Button>}
        <Button onPress={handleSubmit} loading={isEditing ? updateSubscription.isPending : createSubscription.isPending} disabled={!name.trim() || !amount || !category.trim()} style={{ flex: 2 }}>
          {isEditing ? t("common.save", "Save") : t("subscriptions.addSubscription")}
        </Button>
      </View>
    </KeyboardAwareScrollView>
  );
}
