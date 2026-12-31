import { Alert } from "@/lib/utils/alert";
import { useState, useCallback, useEffect } from "react";
import { useLocalSearchParams } from "expo-router";
import { View, Text, FlatList, TouchableOpacity, RefreshControl, ScrollView } from "react-native";
import { AppModal } from "@/components/ui/AppModal";
import { ListEmpty } from "@/components/ui/ListEmpty";
import { ScreenView } from "@/components/ui/ScreenView";
import { useExpenses, useSubscriptions, useDeleteExpense, useDeleteSubscription, useMemberBalances, useHouseholdMembers } from "@/lib/api/queries";
import { AddExpenseForm } from "@/components/forms/AddExpenseForm";
import { SettleUpCard } from "@/components/finances/SettleUpCard";
import { ExportSheet } from "@/components/finances/ExportSheet";
import { SpendingCharts } from "@/components/finances/SpendingCharts";
import { AddSubscriptionForm } from "@/components/forms/AddSubscriptionForm";
import { ListGuideTooltips } from "@/components/guide/ListGuideTooltips";
import SwipeableListItem from "@/components/list/SwipeableListItem";
import SelectModeBar from "@/components/list/SelectModeBar";
import { useSelectMode } from "@/hooks/useSelectMode";
import { notifyWarning } from "@/lib/utils/haptics";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { formatDate } from "@wohnly/shared";
import { formatCurrency } from "@/lib/format/currency";
import { AdBanner } from "@/components/common/AdBanner";
import { HelpCircle, Info, TrendingUp, Wallet, Download, Paperclip, BarChart3, Recycle, Undo2 } from "lucide-react-native";
import { useExpenseCredits, useDeleteCredit } from "@/lib/api/queries-finance";
import { DepositForm } from "@/components/finances/DepositForm";
import { RefundForm } from "@/components/finances/RefundForm";
import * as LucideIcons from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { EXPENSE_CATEGORIES, getCategory } from "@wohnly/shared";
import type { Expense, ExpenseCredit, Subscription } from "@wohnly/shared";
import { useResponsiveLayout } from "@/lib/hooks/useResponsiveLayout";
import { CONTROL_MAX_FONT_SCALE, TITLE_MAX_FONT_SCALE } from "@/constants/typography";

/** The expenses list shows purchases and money back (refunds, deposits) by date. */
type FinanceRow = { type: "expense"; item: Expense } | { type: "credit"; item: ExpenseCredit };

export default function FinancesScreen() {
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const { t, i18n } = useTranslation();
  const { isSmallPhone, screenPadding, titleFontSize } = useResponsiveLayout();
  const frequencyLabels: Record<string, string> = {
    weekly: t("subscriptions.weekly", "Weekly"),
    biweekly: t("subscriptions.biweekly", "Bi-weekly"),
    monthly: t("subscriptions.monthly", "Monthly"),
    quarterly: t("subscriptions.quarterly", "Quarterly"),
    yearly: t("subscriptions.yearly", "Yearly"),
  };
  const { tab: tabParam } = useLocalSearchParams<{ tab?: string }>();

  const [tab, setTab] = useState<"expenses" | "subscriptions">(() =>
    tabParam === "subscriptions" ? "subscriptions" : "expenses"
  );

  // Adjust tab during render when the route param changes (React docs pattern)
  const [prevTabParam, setPrevTabParam] = useState(tabParam);
  if (tabParam !== prevTabParam) {
    setPrevTabParam(tabParam);
    if (tabParam === "subscriptions") setTab("subscriptions");
  }
  const [showExpenseForm, setShowExpenseForm] = useState(false);
  const [showSubForm, setShowSubForm] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [editingSubscription, setEditingSubscription] = useState<Subscription | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [showExport, setShowExport] = useState(false);
  const [showAnalytics, setShowAnalytics] = useState(false);
  const [showDepositForm, setShowDepositForm] = useState(false);
  const [editingCredit, setEditingCredit] = useState<ExpenseCredit | null>(null);

  const expenseSelectMode = useSelectMode();
  const subscriptionSelectMode = useSelectMode();

  const { data: expData, refetch: refetchExp, isLoading: expLoading, error: expError } = useExpenses();
  const { data: subData, refetch: refetchSub, isLoading: subLoading, error: subError } = useSubscriptions();
  const { data: balances } = useMemberBalances();
  const { data: membersData } = useHouseholdMembers();
  const deleteExpense = useDeleteExpense();
  const deleteSubscription = useDeleteSubscription();
  const { data: creditData, refetch: refetchCredits } = useExpenseCredits();
  const deleteCredit = useDeleteCredit();

  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await (tab === "expenses" ? Promise.all([refetchExp(), refetchCredits()]) : refetchSub());
    setRefreshing(false);
  }, [tab, refetchExp, refetchSub, refetchCredits]);

  const allExpenses = expData?.expenses ?? [];
  const expenses = categoryFilter
    ? allExpenses.filter((e) => e.category === categoryFilter)
    : allExpenses;
  const allCredits = creditData?.credits ?? [];
  const credits = categoryFilter ? allCredits.filter((c) => c.category === categoryFilter) : allCredits;
  // Totals are net: refunds and deposits lower them in their own currency.
  const expenseTotals = expenses.reduce<Record<string, number>>((acc, e) => {
    const currency = e.currency || "EUR";
    acc[currency] = (acc[currency] || 0) + parseFloat(e.amount);
    return acc;
  }, {});
  for (const c of credits) {
    const currency = c.currency || "EUR";
    expenseTotals[currency] = Math.round(((expenseTotals[currency] || 0) - parseFloat(c.amount)) * 100) / 100;
  }
  const refundsByExpense = allCredits.reduce<Record<string, number>>((acc, c) => {
    if (c.expenseId) acc[c.expenseId] = (acc[c.expenseId] || 0) + parseFloat(c.amount);
    return acc;
  }, {});
  const financeRows: FinanceRow[] = [
    ...expenses.map((item) => ({ type: "expense" as const, item })),
    ...credits.map((item) => ({ type: "credit" as const, item })),
  ].sort((a, b) => new Date(b.item.date).getTime() - new Date(a.item.date).getTime()
    || new Date(b.item.createdAt).getTime() - new Date(a.item.createdAt).getTime());

  const subscriptions = subData?.subscriptions ?? [];
  const subTotals = subscriptions
    .filter((s) => s.active)
    .reduce<Record<string, number>>((acc, s) => {
      const currency = s.currency || "EUR";
      const amount = parseFloat(s.amount);
      const monthly = s.frequency === "weekly" ? amount * 4.33
        : s.frequency === "biweekly" ? amount * 2.17
        : s.frequency === "quarterly" ? amount / 3
        : s.frequency === "yearly" ? amount / 12
        : amount;
      acc[currency] = (acc[currency] || 0) + monthly;
      return acc;
    }, {});

  // SwipeableListItem asks first, so these delete right away.
  const handleDeleteExpense = (id: string) => {
    notifyWarning();
    deleteExpense.mutate(id);
  };

  const handleDeleteSubscription = (id: string) => {
    notifyWarning();
    deleteSubscription.mutate(id);
  };

  const handleTapExpense = (expense: Expense) => {
    if (expenseSelectMode.isSelectMode) {
      expenseSelectMode.toggleItem(expense.id);
      return;
    }
    setEditingExpense(expense);
  };

  const handleTapSubscription = (subscription: Subscription) => {
    if (subscriptionSelectMode.isSelectMode) {
      subscriptionSelectMode.toggleItem(subscription.id);
      return;
    }
    setEditingSubscription(subscription);
  };

  const handleCloseExpenseModal = () => {
    setShowExpenseForm(false);
    setEditingExpense(null);
  };

  const handleCloseSubModal = () => {
    setShowSubForm(false);
    setEditingSubscription(null);
  };

  const isExpenseModalVisible = showExpenseForm || editingExpense !== null;
  const isSubModalVisible = showSubForm || editingSubscription !== null;

  const activeSelectMode = tab === "expenses" ? expenseSelectMode : subscriptionSelectMode;

  const renderExpense = ({ item }: { item: Expense }) => {
    const cat = getCategory(item.category);
    const CatIcon = (LucideIcons as Record<string, any>)[cat.icon];
    return (
      <SwipeableListItem
        onDelete={() => handleDeleteExpense(item.id)}
        onPress={() => handleTapExpense(item)}
        deleteConfirmTitle={t("expenses.deleteExpense", "Delete Expense")}
        deleteConfirmMessage={
          refundsByExpense[item.id]
            ? t("refunds.deleteExpenseWithRefunds", "Its refunds are deleted too, and balances change back.")
            : t("expenses.deleteConfirmMessage", "Are you sure you want to delete this expense?")
        }
      >
        <View
          style={{
            backgroundColor: colors.card,
            borderRadius: 12,
            padding: 16,
            marginBottom: 8,
            borderWidth: 1,
            borderColor: colors.border,
          }}
        >
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1 }}>
              {CatIcon && (
                <View style={{ width: 32, height: 32, borderRadius: 8, backgroundColor: cat.color + "18", alignItems: "center", justifyContent: "center" }}>
                  <CatIcon size={16} color={cat.color} />
                </View>
              )}
              <Text style={{ fontSize: 16, fontWeight: "600", color: colors.text, flex: 1 }}>{item.title}</Text>
            </View>
            <Text style={{ fontSize: 16, fontWeight: "bold", color: colors.text }}>
              {formatCurrency(item.amount, item.currency)}
            </Text>
          </View>
          <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 4, paddingLeft: 42 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text style={{ fontSize: 13, color: colors.textSecondary }}>
                {item.category ? t(`expenses.categories.${item.category}`, item.category) : ""}
              </Text>
              {(item.attachments?.length ?? 0) > 0 && (
                <Paperclip size={12} color={colors.textSecondary} />
              )}
              {!!refundsByExpense[item.id] && (
                <Text style={{ fontSize: 12, color: colors.success, fontWeight: "600" }}>
                  {t("refunds.refundedAmount", { defaultValue: "{{amount}} refunded", amount: formatCurrency(refundsByExpense[item.id], item.currency) })}
                </Text>
              )}
            </View>
            <Text style={{ fontSize: 13, color: colors.textSecondary }}>{formatDate(item.date, i18n.language)}</Text>
          </View>
        </View>
      </SwipeableListItem>
    );
  };

  const handleTapCredit = (credit: ExpenseCredit) => {
    if (expenseSelectMode.isSelectMode) return;
    setEditingCredit(credit);
  };

  const renderCredit = (item: ExpenseCredit) => {
    const isRefund = item.kind === "refund";
    const Icon = isRefund ? Undo2 : Recycle;
    const receiver = membersData?.members?.find((m) => m.userId === item.receivedById);
    const receiverName = receiver?.nickname || receiver?.displayName || receiver?.email;
    return (
      <SwipeableListItem
        onDelete={() => deleteCredit.mutate(item.id, { onError: () => Alert.alert(t("common.error"), t("common.saveFailed")) })}
        onPress={() => handleTapCredit(item)}
        deleteConfirmTitle={isRefund ? t("refunds.deleteTitle", "Delete refund") : t("deposits.deleteTitle", "Delete deposit")}
        deleteConfirmMessage={isRefund ? t("refunds.deleteMessage", "Balances go back to how they were before this refund.") : t("deposits.deleteMessage", "Balances go back to how they were before this deposit.")}
      >
        <View style={{ backgroundColor: colors.card, borderRadius: 12, padding: 16, marginBottom: 8, borderWidth: 1, borderColor: colors.border }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1 }}>
              <View style={{ width: 32, height: 32, borderRadius: 8, backgroundColor: colors.success + "18", alignItems: "center", justifyContent: "center" }}>
                <Icon size={16} color={colors.success} />
              </View>
              <Text style={{ fontSize: 16, fontWeight: "600", color: colors.text, flex: 1 }}>{item.title}</Text>
            </View>
            <Text
              accessibilityLabel={t("refunds.moneyBackAmount", { defaultValue: "{{amount}} back", amount: formatCurrency(item.amount, item.currency) })}
              style={{ fontSize: 16, fontWeight: "bold", color: colors.success }}
            >
              −{formatCurrency(item.amount, item.currency)}
            </Text>
          </View>
          <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 4, paddingLeft: 42, gap: 8 }}>
            <Text style={{ fontSize: 13, color: colors.textSecondary, flex: 1 }} numberOfLines={1}>
              {isRefund ? t("refunds.badge", "Refund") : t("deposits.badge", "Deposit")}
              {receiverName ? ` · ${t("refunds.receivedByName", { defaultValue: "{{name}} has it", name: receiverName })}` : ""}
            </Text>
            <Text style={{ fontSize: 13, color: colors.textSecondary }}>{formatDate(item.date as Date, i18n.language)}</Text>
          </View>
        </View>
      </SwipeableListItem>
    );
  };

  const renderFinanceRow = ({ item }: { item: FinanceRow }) =>
    item.type === "expense" ? renderExpense({ item: item.item }) : renderCredit(item.item);

  const renderSubscription = ({ item }: { item: Subscription }) => (
    <SwipeableListItem
      onDelete={() => handleDeleteSubscription(item.id)}
      onPress={() => handleTapSubscription(item)}
      deleteConfirmTitle={t("subscriptions.deleteSubscription", "Delete Subscription")}
      deleteConfirmMessage={t("subscriptions.deleteConfirmMessage", "Are you sure you want to delete this subscription?")}
    >
      <View
        style={{
          backgroundColor: colors.card,
          borderRadius: 12,
          padding: 16,
          marginBottom: 8,
          borderWidth: 1,
          borderColor: colors.border,
          opacity: item.active ? 1 : 0.5,
        }}
      >
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ fontSize: 16, fontWeight: "600", color: colors.text, flex: 1 }}>{item.name}</Text>
          <Text style={{ fontSize: 16, fontWeight: "bold", color: colors.text }}>
            {formatCurrency(item.amount, item.currency)}
          </Text>
        </View>
        <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 4 }}>
          <Text style={{ fontSize: 13, color: colors.textSecondary }}>
            {frequencyLabels[item.frequency] ?? item.frequency}{item.category ? ` · ${item.category}` : ""}
          </Text>
          {!item.active && (
            <Text style={{ fontSize: 12, color: colors.destructive, fontWeight: "600" }}>{t("subscriptions.inactive", "Inactive")}</Text>
          )}
        </View>
      </View>
    </SwipeableListItem>
  );

  return (
    <ScreenView style={{ flex: 1, backgroundColor: colors.background }} edges={["top"]}>
      {/* The buttons move to a second line when the title needs the room: long
          languages and large text left it unreadably small, or gone. */}
      <View style={{ padding: screenPadding, paddingBottom: 8, flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", rowGap: 4 }}>
        <View style={{ maxWidth: "100%", flexDirection: "row", alignItems: "center", gap: 4 }}>
          <Text accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE} numberOfLines={1} style={{ flexShrink: 1, fontSize: titleFontSize, fontWeight: "bold", color: colors.text }}>{t("finances.title")}</Text>
          <TouchableOpacity
            onPress={() => setShowHelp(true)}
            accessibilityRole="button"
            accessibilityLabel={t("help.helpAndTips")}
            style={{
              minWidth: 44,
              minHeight: 44,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <HelpCircle size={22} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>
        <View style={{ flexDirection: "row", gap: isSmallPhone ? 4 : 8 }}>
          {tab === "expenses" && (
            <>
              <TouchableOpacity
                onPress={() => setShowDepositForm(true)}
                accessibilityRole="button"
                accessibilityLabel={t("deposits.addTitle", "Bottle deposit")}
                style={{
                  backgroundColor: colors.muted,
                  borderRadius: 10,
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                  minWidth: 44,
                  minHeight: 44,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Recycle size={18} color={colors.textSecondary} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setShowAnalytics(true)}
                accessibilityRole="button"
                accessibilityLabel={t("finances.analytics")}
                style={{
                  backgroundColor: colors.muted,
                  borderRadius: 10,
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                  minWidth: 44,
                  minHeight: 44,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <BarChart3 size={18} color={colors.textSecondary} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setShowExport(true)}
                accessibilityRole="button"
                accessibilityLabel={t("expenses.export")}
                style={{
                  backgroundColor: colors.muted,
                  borderRadius: 10,
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                  minWidth: 44,
                  minHeight: 44,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Download size={18} color={colors.textSecondary} />
              </TouchableOpacity>
            </>
          )}
          <TouchableOpacity
            onPress={() => tab === "expenses" ? setShowExpenseForm(true) : setShowSubForm(true)}
            accessibilityRole="button"
            accessibilityLabel={tab === "expenses" ? t("expenses.addExpense") : t("subscriptions.addSubscription")}
            style={{
              backgroundColor: colors.primary,
              borderRadius: 10,
              paddingHorizontal: isSmallPhone ? 10 : 16,
              paddingVertical: 8,
              justifyContent: "center",
            }}
          >
            <Text maxFontSizeMultiplier={CONTROL_MAX_FONT_SCALE} numberOfLines={1} style={{ color: colors.primaryForeground, fontWeight: "600", fontSize: isSmallPhone ? 14 : 15 }}>+ {t("common.add")}</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Tab switcher */}
      <View style={{ flexDirection: "row", paddingHorizontal: screenPadding, paddingBottom: 8, gap: 8 }}>
        {(["expenses", "subscriptions"] as const).map((tabKey) => (
          <TouchableOpacity
            key={tabKey}
            onPress={() => setTab(tabKey)}
            accessibilityRole="button"
            accessibilityState={{ selected: tab === tabKey }}
            style={{
              flex: 1,
              paddingVertical: 10,
              borderRadius: 8,
              backgroundColor: tab === tabKey ? colors.primary : colors.muted,
              alignItems: "center",
            }}
          >
            <Text maxFontSizeMultiplier={CONTROL_MAX_FONT_SCALE}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
              style={{
                color: tab === tabKey ? colors.primaryForeground : colors.text,
                fontWeight: "600",
                fontSize: isSmallPhone ? 13 : 14,
              }}
            >
              {tabKey === "expenses" ? t("expenses.title") : t("subscriptions.title")}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <SelectModeBar
        isSelectMode={activeSelectMode.isSelectMode}
        selectedCount={activeSelectMode.selectedCount}
        onToggleSelectMode={activeSelectMode.toggleSelectMode}
        onSelectAll={() =>
          activeSelectMode.selectAll(
            tab === "expenses"
              ? expenses.map((e) => e.id)
              : subscriptions.map((s) => s.id)
          )
        }
        onDeleteSelected={() =>
          activeSelectMode.deleteSelected((id) =>
            tab === "expenses"
              ? deleteExpense.mutate(id)
              : deleteSubscription.mutate(id)
          )
        }
        onCancel={activeSelectMode.clearSelection}
        totalCount={tab === "expenses" ? expenses.length : subscriptions.length}
      />

      {/* Category filter (expenses tab only) */}
      {tab === "expenses" && allExpenses.length > 0 && (
        <ScrollView keyboardShouldPersistTaps="handled"
          horizontal
          showsHorizontalScrollIndicator={false}
          // A ScrollView may shrink by default; on a short phone the list
          // below squeezed this row until the chips were cut in half.
          style={{ flexGrow: 0, flexShrink: 0 }}
          contentContainerStyle={{ paddingHorizontal: 16, gap: 6, paddingBottom: 8 }}
        >
          <TouchableOpacity
            onPress={() => setCategoryFilter(null)}
            accessibilityRole="button"
            accessibilityState={{ selected: !categoryFilter }}
            style={{
              paddingVertical: 6,
              paddingHorizontal: 12,
              borderRadius: 16,
              backgroundColor: !categoryFilter ? colors.primary : colors.muted,
            }}
          >
            <Text maxFontSizeMultiplier={CONTROL_MAX_FONT_SCALE} style={{ fontSize: 12, fontWeight: "600", color: !categoryFilter ? colors.primaryForeground : colors.textSecondary }}>
              {t("expenses.allCategories", "All")}
            </Text>
          </TouchableOpacity>
          {EXPENSE_CATEGORIES.filter((cat) => allExpenses.some((e) => e.category === cat.id)).map((cat) => {
            const isActive = categoryFilter === cat.id;
            const CatIcon = (LucideIcons as Record<string, any>)[cat.icon];
            return (
              <TouchableOpacity
                key={cat.id}
                onPress={() => setCategoryFilter(isActive ? null : cat.id)}
                accessibilityRole="button"
                accessibilityState={{ selected: isActive }}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 4,
                  paddingVertical: 6,
                  paddingHorizontal: 12,
                  borderRadius: 16,
                  backgroundColor: isActive ? cat.color + "20" : colors.muted,
                  borderWidth: isActive ? 1 : 0,
                  borderColor: cat.color,
                }}
              >
                {CatIcon && <CatIcon size={12} color={isActive ? cat.color : colors.textSecondary} />}
                <Text style={{ fontSize: 12, fontWeight: "600", color: isActive ? cat.color : colors.textSecondary }}>
                  {t(`expenses.categories.${cat.id}`, cat.id)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}

      {/* Summary card */}
      {tab === "expenses" ? (
        <View style={{ backgroundColor: colors.primary, padding: isSmallPhone ? 16 : 20, marginHorizontal: screenPadding, marginBottom: 8, borderRadius: 16 }}>
          <Text style={{ color: colors.primaryForeground, opacity: 0.85, fontSize: 14 }}>{t("expenses.totalExpenses")}</Text>
          {Object.keys(expenseTotals).length === 0 ? (
            <Text maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ color: colors.primaryForeground, fontSize: 28, fontWeight: "bold", marginTop: 4 }}>
              {formatCurrency(0, balances?.baseCurrency)}
            </Text>
          ) : (
            Object.entries(expenseTotals).map(([currency, total]) => (
              <Text maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE} key={currency} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ color: colors.primaryForeground, fontSize: 28, fontWeight: "bold", marginTop: 4 }}>
                {formatCurrency(total, currency)}
              </Text>
            ))
          )}
        </View>
      ) : (
        <View style={{ backgroundColor: "#4f46e5", padding: isSmallPhone ? 16 : 20, marginHorizontal: screenPadding, marginBottom: 8, borderRadius: 16 }}>
          <Text style={{ color: "rgba(255,255,255,0.9)", fontSize: 14 }}>{t("subscriptions.monthlyCost")}</Text>
          {Object.keys(subTotals).length === 0 ? (
            <Text maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ color: "#fff", fontSize: 28, fontWeight: "bold", marginTop: 4 }}>
              {formatCurrency(0, balances?.baseCurrency)}
            </Text>
          ) : (
            Object.entries(subTotals).map(([currency, total]) => (
              <Text maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE} key={currency} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ color: "#fff", fontSize: 28, fontWeight: "bold", marginTop: 4 }}>
                {formatCurrency(Math.round(total * 100) / 100, currency)}
              </Text>
            ))
          )}
        </View>
      )}

      {/* Settle Up Card */}
      {tab === "expenses" && <SettleUpCard />}

      {/* List */}
      {tab === "expenses" ? (
        <FlatList keyboardShouldPersistTaps="handled"
          data={financeRows}
          renderItem={renderFinanceRow}
          keyExtractor={(row: FinanceRow) => `${row.type}:${row.item.id}`}
          contentContainerStyle={{ paddingHorizontal: screenPadding }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
          ListEmptyComponent={
            categoryFilter && tab === "expenses" ? (
              <ListEmpty title={t("expenses.noneInCategory", "No expenses in this category.")} />
            ) : (
              <ListEmpty
                loading={expLoading}
                error={!expData && expError}
                onRetry={() => refetchExp()}
                title={t("expenses.empty")}
                description={t("expenses.emptyDescription", "Add a shared cost and Wohnly works out who owes whom.")}
                actionLabel={t("expenses.addExpense", "Add expense")}
                onAction={() => setShowExpenseForm(true)}
              />
            )
          }
        />
      ) : (
        <FlatList keyboardShouldPersistTaps="handled"
          data={subscriptions}
          renderItem={renderSubscription}
          keyExtractor={(item: Subscription) => item.id}
          contentContainerStyle={{ paddingHorizontal: screenPadding }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
          ListEmptyComponent={
            <ListEmpty
              loading={subLoading}
              error={!subData && subError}
              onRetry={() => refetchSub()}
              title={t("subscriptions.empty")}
              description={t("subscriptions.emptyDescription", "Track streaming, internet or rent that repeats, and see what the household pays each month.")}
              actionLabel={t("subscriptions.addSubscription", "Add subscription")}
              onAction={() => setShowSubForm(true)}
            />
          }
        />
      )}

      {!activeSelectMode.isSelectMode && !isExpenseModalVisible && !isSubModalVisible &&
        !showHelp && !showAnalytics && !showExport && !showDepositForm && !editingCredit && <AdBanner />}

      <ListGuideTooltips
        feature={tab}
        hasItems={tab === "expenses" ? expenses.length > 0 : subscriptions.length > 0}
      />

      {/* Help Modal */}
      <AppModal visible={showHelp} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setShowHelp(false)}>
        <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: 24 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
            <Text accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE} style={{ fontSize: 24, fontWeight: "bold", color: colors.text }}>{t("help.finances")}</Text>
            <TouchableOpacity onPress={() => setShowHelp(false)} accessibilityRole="button">
              <Text style={{ color: colors.primary, fontWeight: "600", fontSize: 16 }}>{t("common.done")}</Text>
            </TouchableOpacity>
          </View>

          <View style={{ gap: 20 }}>
            <View style={{ flexDirection: "row", gap: 14 }}>
              <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: colors.primary + "15", alignItems: "center", justifyContent: "center" }}>
                <Wallet size={22} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 17, fontWeight: "600", color: colors.text, marginBottom: 4 }}>{t("expenses.title")}</Text>
                <Text style={{ fontSize: 14, color: colors.textSecondary, lineHeight: 20 }}>{t("help.expenses")}</Text>
              </View>
            </View>

            <View style={{ flexDirection: "row", gap: 14 }}>
              <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: colors.success + "15", alignItems: "center", justifyContent: "center" }}>
                <TrendingUp size={22} color={colors.success} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 17, fontWeight: "600", color: colors.text, marginBottom: 4 }}>{t("balances.totalBalance")}</Text>
                <Text style={{ fontSize: 14, color: colors.textSecondary, lineHeight: 20 }}>{t("guide.financesBalance")}</Text>
              </View>
            </View>

            <View style={{ flexDirection: "row", gap: 14 }}>
              <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: "#6366f115", alignItems: "center", justifyContent: "center" }}>
                <Info size={22} color="#6366f1" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 17, fontWeight: "600", color: colors.text, marginBottom: 4 }}>{t("subscriptions.title")}</Text>
                <Text style={{ fontSize: 14, color: colors.textSecondary, lineHeight: 20 }}>{t("help.subscriptions")}</Text>
              </View>
            </View>
          </View>

          {/* Balance summary */}
          {balances?.members && balances.members.length > 0 && (
            <View style={{ marginTop: 32, padding: 20, backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.border }}>
              <Text style={{ fontSize: 18, fontWeight: "700", color: colors.text, marginBottom: 12 }}>{t("balances.totalBalance")}</Text>
              {balances.members.map((member) => (
                <View key={member.memberId} style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 8 }}>
                  <Text style={{ color: colors.text }}>{membersData?.members?.find(m => m.id === member.memberId)?.nickname || member.displayName}</Text>
                  <Text style={{ fontWeight: "600", color: member.totalBalance > 0 ? colors.success : member.totalBalance < 0 ? colors.destructive : colors.textSecondary }}>
                    {formatCurrency(member.totalBalance, balances?.baseCurrency)}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      </AppModal>

      {/* Expense Modal (create + edit) */}
      <AppModal visible={isExpenseModalVisible} animationType="slide" presentationStyle="pageSheet" onRequestClose={handleCloseExpenseModal}>
        <View style={{ flex: 1, backgroundColor: colors.background }}>
          <AddExpenseForm
            editItem={editingExpense ?? undefined}
            onSuccess={handleCloseExpenseModal}
            onCancel={handleCloseExpenseModal}
          />
        </View>
      </AppModal>

      {/* Analytics Modal */}
      <AppModal visible={showAnalytics} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setShowAnalytics(false)}>
        <View style={{ flex: 1, backgroundColor: colors.background }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 16 }}>
            <Text style={{ fontSize: 20, fontWeight: "bold", color: colors.text }}>{t("finances.analytics", "Spending Analytics")}</Text>
            <TouchableOpacity onPress={() => setShowAnalytics(false)} accessibilityRole="button">
              <Text style={{ color: colors.primary, fontWeight: "600", fontSize: 16 }}>{t("common.done")}</Text>
            </TouchableOpacity>
          </View>
          <SpendingCharts />
        </View>
      </AppModal>

      {/* Export Modal */}
      <AppModal visible={showExport} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setShowExport(false)}>
        <View style={{ flex: 1, backgroundColor: colors.background }}>
          <ExportSheet onClose={() => setShowExport(false)} />
        </View>
      </AppModal>

      {/* Bottle deposit (create + edit) */}
      <AppModal
        visible={showDepositForm || editingCredit?.kind === "deposit"}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => { setShowDepositForm(false); setEditingCredit(null); }}
      >
        <View style={{ flex: 1, backgroundColor: colors.background }}>
          <DepositForm
            key={editingCredit?.id ?? "new"}
            editCredit={editingCredit?.kind === "deposit" ? editingCredit : undefined}
            onDone={() => { setShowDepositForm(false); setEditingCredit(null); }}
          />
        </View>
      </AppModal>

      {/* Refund (edit from the list) */}
      <AppModal
        visible={editingCredit?.kind === "refund"}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setEditingCredit(null)}
      >
        <View style={{ flex: 1, backgroundColor: colors.background }}>
          {editingCredit?.kind === "refund" && (() => {
            const purchase = allExpenses.find((e) => e.id === editingCredit.expenseId);
            return purchase ? (
              <RefundForm expense={purchase} editCredit={editingCredit} onDone={() => setEditingCredit(null)} />
            ) : null;
          })()}
        </View>
      </AppModal>

      {/* Subscription Modal (create + edit) */}
      <AppModal visible={isSubModalVisible} animationType="slide" presentationStyle="pageSheet" onRequestClose={handleCloseSubModal}>
        <View style={{ flex: 1, backgroundColor: colors.background }}>
          <AddSubscriptionForm
            editItem={editingSubscription ?? undefined}
            onSuccess={handleCloseSubModal}
            onCancel={handleCloseSubModal}
          />
        </View>
      </AppModal>
    </ScreenView>
  );
}
