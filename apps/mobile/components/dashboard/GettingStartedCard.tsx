import React, { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, Platform, StyleSheet } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import {
  CheckCircle2,
  ChevronRight,
  HelpCircle,
  Pencil,
  ShoppingCart,
  Sparkles,
  Trash2,
  UserPlus,
  Wallet,
  X,
} from "lucide-react-native";
import { Colors } from "@/constants/Colors";
import { useTheme } from "@/lib/hooks/useTheme";
import { gettingStartedMode } from "@/lib/household/gettingStarted";
import { openInTab } from "@/lib/utils/tabNavigation";
import { shareText } from "@/lib/utils/share-text";

const DISMISSED_KEY = "wohnly_getting_started_dismissed";

interface GettingStartedCardProps {
  /** False until every list has loaded, so finished steps never flash as open. */
  ready: boolean;
  memberCount: number;
  hasShoppingItems: boolean;
  hasTodos: boolean;
  hasChores: boolean;
  hasExpenses: boolean;
  inviteCode?: string;
  /** When this person joined the household. */
  joinedAt?: string | Date;
}

/**
 * The introduction new people see on the Home tab. Someone setting up a
 * household gets the first steps. Someone joining one that is already in use
 * gets two short tips instead, because those steps are done.
 */
export function GettingStartedCard({
  ready,
  memberCount,
  hasShoppingItems,
  hasTodos,
  hasChores,
  hasExpenses,
  inviteCode,
  joinedAt,
}: GettingStartedCardProps) {
  const { colorScheme } = useTheme();
  const colors = Colors[colorScheme];
  const { t } = useTranslation();
  const router = useRouter();
  // Hidden until the stored answer is known, so a dismissed card never flashes.
  const [dismissed, setDismissed] = useState(true);
  const [now] = useState(() => Date.now());

  useEffect(() => {
    AsyncStorage.getItem(DISMISSED_KEY)
      .then((v) => setDismissed(v === "true"))
      .catch(() => {});
  }, []);

  const handleDismiss = () => {
    setDismissed(true);
    AsyncStorage.setItem(DISMISSED_KEY, "true").catch(() => {});
  };

  const handleShareInvite = async () => {
    if (!inviteCode) return;
    await shareText(
      `${t("household.shareCode")} ${inviteCode}\n\nhttps://wohnly.app/join?code=${inviteCode}`,
      t("dashboard.inviteLinkCopied", "Invite link copied to clipboard!"),
    );
  };

  const steps = [
    {
      id: "invite",
      title: t("household.inviteMembers"),
      description: t("onboarding.step4Desc"),
      icon: <UserPlus size={18} color={memberCount > 1 ? colors.success : colors.primary} />,
      completed: memberCount > 1,
      onPress: handleShareInvite,
    },
    {
      id: "expenses",
      title: t("expenses.title"),
      description: t("help.expenses"),
      icon: <Wallet size={18} color={hasExpenses ? colors.success : "#b45309"} />,
      completed: hasExpenses,
      onPress: () => openInTab(router, "/(app)/(finances)"),
    },
    {
      id: "shopping",
      title: t("shopping.title"),
      description: t("help.shoppingListDesc"),
      icon: <ShoppingCart size={18} color={hasShoppingItems ? colors.success : "#3b82f6"} />,
      completed: hasShoppingItems,
      onPress: () => openInTab(router, "/(app)/(lists)/shopping"),
    },
    {
      id: "todos",
      title: t("todos.title"),
      description: t("help.todosDesc"),
      icon: <CheckCircle2 size={18} color={hasTodos ? colors.success : "#0d9488"} />,
      completed: hasTodos,
      onPress: () => openInTab(router, "/(app)/(lists)/todos"),
    },
    {
      id: "chores",
      title: t("chores.title"),
      description: t("help.choresDesc"),
      icon: <Sparkles size={18} color={hasChores ? colors.success : "#6366f1"} />,
      completed: hasChores,
      onPress: () => openInTab(router, "/(app)/(lists)/chores"),
    },
  ];

  const mode = gettingStartedMode({
    // Expenses don't keep the card open: not every household shares costs.
    openSteps: steps.filter((s) => !s.completed && s.id !== "expenses").length,
    memberCount,
    joinedAt,
    now,
  });
  if (!ready || dismissed || !mode) return null;

  const isWeb = Platform.OS === "web";
  const tips = [
    {
      id: "edit",
      title: t(isWeb ? "onboarding.step3TitleWeb" : "onboarding.step3TitleMobile"),
      description: t(isWeb ? "onboarding.step3DescWeb" : "onboarding.step3DescMobile"),
      icon: <Pencil size={18} color={colors.primary} />,
    },
    {
      id: "delete",
      title: t(isWeb ? "onboarding.step2TitleWeb" : "onboarding.step2TitleMobile"),
      description: t(isWeb ? "onboarding.step2DescWeb" : "onboarding.step2DescMobile"),
      icon: <Trash2 size={18} color={colors.primary} />,
    },
  ];

  return (
    <View style={[styles.container, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.headerRow}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {t("help.gettingStarted")}
        </Text>
        <TouchableOpacity
          onPress={handleDismiss}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel={t("common.dismiss", "Dismiss")}
        >
          <X size={20} color={colors.textSecondary} />
        </TouchableOpacity>
      </View>
      <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
        {mode === "steps"
          ? t("dashboard.gettingStartedCardDesc", "A few quick steps to set up your household.")
          : t("help.managingListsDesc")}
      </Text>

      {mode === "steps"
        ? steps.map((step) => (
            <TouchableOpacity
              key={step.id}
              onPress={step.onPress}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={step.completed ? step.title : `${step.title}. ${step.description}`}
              accessibilityValue={step.completed ? { text: t("common.done") } : undefined}
              style={[styles.row, { borderBottomColor: colors.border }]}
            >
              <View style={[styles.iconWrapper, { backgroundColor: step.completed ? colors.success + "15" : colors.muted }]}>
                {step.icon}
              </View>
              <View style={styles.texts}>
                <Text
                  style={[
                    styles.rowTitle,
                    {
                      color: step.completed ? colors.textSecondary : colors.text,
                      textDecorationLine: step.completed ? "line-through" : "none",
                    },
                  ]}
                >
                  {step.title}
                </Text>
                {!step.completed && (
                  <Text style={[styles.rowDescription, { color: colors.textSecondary }]}>{step.description}</Text>
                )}
              </View>
              {step.completed ? (
                <CheckCircle2 size={18} color={colors.success} />
              ) : (
                <ChevronRight size={18} color={colors.textSecondary} />
              )}
            </TouchableOpacity>
          ))
        : tips.map((tip) => (
            <View key={tip.id} accessible style={[styles.row, { borderBottomColor: colors.border }]}>
              <View style={[styles.iconWrapper, { backgroundColor: colors.muted }]}>{tip.icon}</View>
              <View style={styles.texts}>
                <Text style={[styles.rowTitle, { color: colors.text }]}>{tip.title}</Text>
                <Text style={[styles.rowDescription, { color: colors.textSecondary }]}>{tip.description}</Text>
              </View>
            </View>
          ))}

      <TouchableOpacity
        onPress={() => router.push("/(app)/(more)/help" as any)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={t("help.helpAndTips")}
        style={styles.helpRow}
      >
        <HelpCircle size={18} color={colors.primary} />
        <Text style={[styles.helpText, { color: colors.primary }]}>{t("help.helpAndTips")}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 20,
    paddingBottom: 8,
    marginBottom: 24,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  title: {
    flexShrink: 1,
    fontSize: 18,
    fontWeight: "700",
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 12,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 56,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iconWrapper: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  texts: {
    flex: 1,
    marginRight: 8,
  },
  rowTitle: {
    fontSize: 15,
    fontWeight: "600",
  },
  rowDescription: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 2,
  },
  helpRow: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 8,
    minHeight: 48,
  },
  helpText: {
    flexShrink: 1,
    fontSize: 15,
    fontWeight: "600",
  },
});
