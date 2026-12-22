import { useState } from "react";
import { View, Text } from "react-native";
import { Alert } from "@/lib/utils/alert";
import { useTranslation } from "react-i18next";
import type { ExpenseCredit } from "@wohnly/shared";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { DatePicker } from "../ui/DatePicker";
import { Checkbox } from "../ui/Checkbox";
import { KeyboardAwareScrollView } from "../ui/KeyboardAware";
import { MemberChoice } from "./MemberChoice";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { formatCurrency } from "@/lib/format/currency";
import { useHouseholdMembers, useMemberBalances } from "@/lib/api/queries";
import { useCreateDeposit, useDeleteCredit, useUpdateCredit } from "@/lib/api/queries-finance";
import { confirmAction } from "@/lib/utils/confirm";
import { allocateCents, newClientRequestId, parseCents } from "@/lib/utils/savedSplit";

interface DepositFormProps {
  editCredit?: ExpenseCredit;
  onDone: () => void;
}

/**
 * Bottle deposit (Pfand) or other money back without a receipt. The person who
 * returned the bottles holds the money; it's credited to the people who share it.
 */
export function DepositForm({ editCredit, onDone }: DepositFormProps) {
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const { t } = useTranslation();
  const { data: membersData } = useHouseholdMembers();
  const { data: balances } = useMemberBalances();
  const createDeposit = useCreateDeposit();
  const updateCredit = useUpdateCredit();
  const deleteCredit = useDeleteCredit();
  const [clientRequestId] = useState(newClientRequestId);

  const members = membersData?.members ?? [];
  const nameOf = (m: (typeof members)[number]) => m.nickname || m.displayName || m.email || t("common.member", "Member");
  const currency = editCredit?.currency ?? balances?.baseCurrency ?? "EUR";

  const [amount, setAmount] = useState(editCredit ? Number(editCredit.amount).toFixed(2) : "");
  const [title, setTitle] = useState(editCredit?.title ?? t("deposits.defaultTitle", "Bottle deposit"));
  const [note, setNote] = useState(editCredit?.description ?? "");
  const [date, setDate] = useState<Date>(editCredit ? new Date(editCredit.date) : new Date());
  const [receiverUserId, setReceiverUserId] = useState<string | undefined>(editCredit?.receivedById);
  const receivedBy = receiverUserId ?? members.find((m) => m.isCurrentUser)?.userId;
  // Null means everyone; a list means only those people.
  const [sharedBy, setSharedBy] = useState<string[] | null>(editCredit ? editCredit.splits.map((s) => s.memberId) : null);
  const participants = sharedBy ?? members.map((m) => m.id);
  const [error, setError] = useState<string | undefined>();

  const amountCents = parseCents(amount) ?? 0;
  const preview = allocateCents(amountCents, participants.map((memberId) => ({ memberId, weight: 1 })));

  const toggle = (id: string, on: boolean) => {
    const next = on ? [...participants, id] : participants.filter((x) => x !== id);
    setSharedBy(members.filter((m) => next.includes(m.id)).map((m) => m.id));
  };

  const handleSave = async () => {
    const problem = !title.trim()
      ? t("expenses.enterTitle", "Please enter a title")
      : parseCents(amount) === null || amountCents <= 0
        ? t("expenses.invalidAmount", "Please enter a valid amount")
        : !participants.length
          ? t("financeSplit.errorNobody", "Choose at least one person.")
          : undefined;
    setError(problem);
    if (problem) return;
    const body = {
      amount: amountCents / 100,
      title: title.trim(),
      description: note.trim() || null,
      date: date.toISOString(),
      receivedById: receivedBy,
      participantIds: participants,
    };
    try {
      if (editCredit) await updateCredit.mutateAsync({ id: editCredit.id, ...body });
      else await createDeposit.mutateAsync({ ...body, currency, category: "groceries", clientRequestId });
      onDone();
    } catch (err) {
      Alert.alert(t("common.errorTitle", "Error"), err instanceof Error ? err.message : t("deposits.saveFailed", "Couldn't save the deposit."));
    }
  };

  const handleDelete = () => {
    if (!editCredit) return;
    confirmAction(t("deposits.deleteTitle", "Delete deposit"), t("deposits.deleteMessage", "Balances go back to how they were before this deposit."), async () => {
      await deleteCredit.mutateAsync(editCredit.id);
      onDone();
    });
  };

  return (
    <KeyboardAwareScrollView contentContainerStyle={{ padding: 16, gap: 4 }}>
      <Text accessibilityRole="header" style={{ fontSize: 20, fontWeight: "bold", color: colors.text, marginBottom: 4 }}>
        {editCredit ? t("deposits.editTitle", "Edit deposit") : t("deposits.addTitle", "Bottle deposit")}
      </Text>
      <Text style={{ fontSize: 14, color: colors.textSecondary, marginBottom: 12 }}>
        {t("deposits.intro", "Returned bottles or crates? Record the money here. No receipt needed.")}
      </Text>

      <Input
        label={t("deposits.amountLabel", { defaultValue: "Amount ({{currency}})", currency })}
        placeholder="0.00"
        value={amount}
        onChangeText={setAmount}
        keyboardType="decimal-pad"
        style={{ fontSize: 24, fontWeight: "600" }}
      />

      <MemberChoice
        label={t("deposits.receivedBy", "Who has the money?")}
        members={members.map((m) => ({ id: m.userId, name: nameOf(m) }))}
        selectedId={receivedBy}
        onSelect={setReceiverUserId}
      />

      <Text style={{ fontSize: 14, fontWeight: "500", color: colors.text, marginBottom: 6 }}>
        {t("deposits.sharedBy", "Whose money is it?")}
      </Text>
      <View style={{ backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: error ? colors.destructive : colors.border, padding: 14, marginBottom: 12 }}>
        {members.map((m) => (
          <View key={m.id} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 }}>
            <View style={{ flex: 1 }}>
              <Checkbox checked={participants.includes(m.id)} onCheckedChange={(on) => toggle(m.id, on)} label={nameOf(m)} />
            </View>
            <Text style={{ fontSize: 13, color: colors.textSecondary }}>
              {participants.includes(m.id) ? formatCurrency((preview.get(m.id) ?? 0) / 100, currency) : ""}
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
        <Button onPress={handleSave} loading={createDeposit.isPending || updateCredit.isPending} style={{ flex: 2 }}>
          {editCredit ? t("common.save", "Save") : t("deposits.save", "Save deposit")}
        </Button>
      </View>
    </KeyboardAwareScrollView>
  );
}
