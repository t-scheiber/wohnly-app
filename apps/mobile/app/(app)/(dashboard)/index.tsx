import { View, Text, ScrollView, RefreshControl, Pressable } from "react-native";
import { useState, useCallback, useEffect } from "react";
import { Platform } from "react-native";
import { registerForPushNotifications } from "@/lib/notifications/setup";
import { useRouter } from "expo-router";
import { ScreenView } from "@/components/ui/ScreenView";
import { useTranslation } from "react-i18next";
import { CheckSquare, ShoppingCart, Sparkles, DollarSign, CalendarDays, CreditCard } from "lucide-react-native";
import { authClient } from "@/lib/auth/client";
import { useMemberBalances, useHouseholdMembers, useShoppingList, useTodos, useChores } from "@/lib/api/queries";
import { useHousehold } from "@/lib/hooks/useHousehold";
import { HouseholdOnboarding } from "@/components/household/HouseholdOnboarding";
import { GettingStartedCard } from "@/components/dashboard/GettingStartedCard";
import { DeviceOnboardingBanners } from "@/components/dashboard/DeviceOnboardingBanners";
import { AdBanner } from "@/components/common/AdBanner";
import { HelpButton } from "@/components/common/HelpButton";
import { Spinner } from "@/components/ui/Spinner";
import { Button } from "@/components/ui/Button";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { formatCurrency } from "@/lib/format/currency";
import { useResponsiveLayout } from "@/lib/hooks/useResponsiveLayout";
import { TITLE_MAX_FONT_SCALE } from "@/constants/typography";
import { openInTab } from "@/lib/utils/tabNavigation";

export default function DashboardScreen() {
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const router = useRouter();
  const { t } = useTranslation();
  const {
    isSmallPhone,
    isTabletOrWider,
    screenPadding,
    cardPadding,
    titleFontSize,
  } = useResponsiveLayout();
  const singleColumnActions = !isTabletOrWider;
  const { data: session } = authClient.useSession();
  const { data: household, isLoading: householdLoading, isError: householdError, refetch: refetchHousehold } = useHousehold();
  const { data: balances, refetch } = useMemberBalances();
  const { data: membersData, refetch: refetchMembers } = useHouseholdMembers();
  
  // Data for GettingStartedCard
  const { data: shoppingData } = useShoppingList();
  const { data: todosData } = useTodos();
  const { data: choresData } = useChores();

  const [refreshing, setRefreshing] = useState(false);
  // Keeps the "Household created" invite-code step on screen after the
  // household query flips to hasHousehold.
  const [showingInviteStep, setShowingInviteStep] = useState(false);

  // Build a map of memberId -> display name (nickname > displayName) + isCurrentUser
  const memberDisplayMap = new Map<string, { name: string; isYou: boolean }>();
  if (membersData?.members) {
    for (const m of membersData.members) {
      memberDisplayMap.set(m.id, {
        name: m.nickname || m.displayName || m.email || "Unknown",
        isYou: m.isCurrentUser,
      });
    }
  }

  const myMemberId = membersData?.members.find((m) => m.isCurrentUser)?.id;

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([refetch(), refetchMembers()]);
    setRefreshing(false);
  }, [refetch, refetchMembers]);

  const firstName = session?.user?.name?.split(" ")[0];

  // Ask for notifications once the user is in a household: that is when
  // device approvals, nudges and reminders start to matter.
  // Wait until the invite-code step is closed so the system prompt doesn't
  // cover the code.
  const readyForPushPrompt = !!household?.hasHousehold && !showingInviteStep;
  useEffect(() => {
    if (!readyForPushPrompt || Platform.OS === "web") return;
    registerForPushNotifications({ prompt: true }).catch(() => {});
  }, [readyForPushPrompt]);

  // Loading state
  if (householdLoading) {
    return <Spinner fullScreen />;
  }

  if (householdError && !household) {
    return <ScreenView style={{ backgroundColor: colors.background }} edges={["top"]}>
      <View style={{ padding: 24, gap: 16 }}>
        <Text style={{ color: colors.text, fontSize: 16, lineHeight: 22 }}>
          {t("dashboard.loadError", "We could not load your household. Check your connection and try again.")}
        </Text>
        <Button variant="outline" onPress={() => refetchHousehold()} style={{ alignSelf: "flex-start" }}>
          {t("common.retry")}
        </Button>
      </View>
    </ScreenView>;
  }

  // No household — show onboarding
  if (!household?.hasHousehold || showingInviteStep) {
    return (
      <ScreenView style={{ backgroundColor: colors.background }} edges={["top"]}>
        <HouseholdOnboarding
          userName={firstName}
          onCreated={() => setShowingInviteStep(true)}
          onFinished={() => setShowingInviteStep(false)}
        />
      </ScreenView>
    );
  }

  // Has household — show dashboard
  const quickActions = [
    { title: t("todos.title"), icon: <CheckSquare size={22} color="#fff" />, route: "/(app)/(lists)/todos" as const, color: "#0f766e" },
    { title: t("shopping.title"), icon: <ShoppingCart size={22} color="#fff" />, route: "/(app)/(lists)/shopping" as const, color: "#1d4ed8" },
    { title: t("chores.title"), icon: <Sparkles size={22} color="#fff" />, route: "/(app)/(lists)/chores" as const, color: "#4f46e5" },
    { title: t("finances.title"), icon: <DollarSign size={22} color="#fff" />, route: "/(app)/(finances)" as const, color: "#047857" },
    { title: t("subscriptions.title"), icon: <CreditCard size={22} color="#fff" />, route: "/(app)/(finances)?tab=subscriptions" as const, color: "#b45309" },
    { title: t("events.title"), icon: <CalendarDays size={22} color="#fff" />, route: "/(app)/(events)" as const, color: "#6d28d9" },
  ];

  return (
    <ScreenView style={{ backgroundColor: colors.background }} edges={["top"]}>
      <ScrollView keyboardShouldPersistTaps="handled"
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: screenPadding, flexGrow: 1 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />
        }
      >
        {/* Welcome */}
        <View style={{ marginBottom: 24 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 }}>
            <Text accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE}
              style={{
                flexShrink: 1,
                fontSize: titleFontSize,
                fontWeight: "bold",
                color: colors.text,
              }}
            >
              {t("dashboard.welcome")}{firstName ? `, ${firstName}` : ""}
            </Text>
            <HelpButton />
          </View>
          {balances?.householdName && (
            <Text style={{ fontSize: 16, color: colors.textSecondary }}>
              {balances.householdName}
            </Text>
          )}
        </View>

        <DeviceOnboardingBanners />

        {/* Getting Started for new households/members */}
        <GettingStartedCard
          memberCount={membersData?.members?.length ?? 0}
          ready={!!membersData && !!shoppingData && !!todosData && !!choresData && !!balances}
          hasShoppingItems={(shoppingData?.items?.length ?? 0) > 0}
          hasTodos={(todosData?.todos?.length ?? 0) > 0}
          hasChores={(choresData?.chores?.length ?? 0) > 0}
          hasExpenses={!!balances?.members.some((m) => m.expenses.paid > 0 || m.expenses.owed > 0)}
          joinedAt={balances?.members.find((m) => m.memberId === myMemberId)?.joinedAt}
          inviteCode={household?.inviteCode ?? undefined}
        />

        {/* Quick Actions */}
        <View
          style={{
            flexDirection: singleColumnActions ? "column" : "row",
            flexWrap: singleColumnActions ? "nowrap" : "wrap",
            gap: 12,
            marginBottom: 32,
          }}
        >
          {quickActions.map((action) => (
            <Pressable
              key={action.title}
              onPress={() => openInTab(router, action.route)}
              accessibilityRole="button"
              accessibilityLabel={action.title}
              style={({ pressed }) => [
                { opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] },
                {
                  backgroundColor: action.color,
                  borderRadius: 16,
                  padding: singleColumnActions ? 16 : 20,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 10,
                },
                singleColumnActions
                  ? { width: "100%" }
                  : { flexBasis: "45%", flexGrow: 1 },
              ]}
            >
              {action.icon}
              <Text
                style={{
                  flexShrink: 1,
                  color: "#fff",
                  fontSize: isSmallPhone ? 15 : 17,
                  fontWeight: "600",
                }}
              >
                {action.title}
              </Text>
            </Pressable>
          ))}
        </View>

        {/* Balances */}
        {balances?.members && balances.members.length > 0 && (
          <View>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", marginBottom: 12 }}>
              <Text style={{ fontSize: 20, fontWeight: "bold", color: colors.text }}>
                {t("balances.totalBalance")}
              </Text>
              <Pressable
                onPress={() => router.push("/(app)/(finances)" as any)}
                accessibilityRole="button"
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
              >
                <Text style={{ fontSize: 14, color: colors.primary, fontWeight: "600" }}>{t("common.seeAll")}</Text>
              </Pressable>
            </View>
            {balances.members.map((member) => (
              <View
                key={member.memberId}
                style={{
                  backgroundColor: colors.card,
                  borderRadius: 12,
                  padding: cardPadding,
                  marginBottom: 8,
                  borderWidth: 1,
                  borderColor: colors.border,
                  flexDirection: "row",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, fontSize: 16, fontWeight: "600", color: colors.text }}>
                  {memberDisplayMap.get(member.memberId)?.name ?? member.displayName}
                  {memberDisplayMap.get(member.memberId)?.isYou ? ` (${t("settings.you")})` : ""}
                </Text>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.75}
                  style={{
                    marginLeft: 8,
                    fontSize: 18,
                    fontWeight: "bold",
                    color: member.totalBalance > 0 ? colors.success : member.totalBalance < 0 ? colors.destructive : colors.textSecondary,
                  }}
                >
                  {member.totalBalance > 0 ? "+" : ""}
                  {formatCurrency(member.totalBalance, balances?.baseCurrency)}
                </Text>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
      <AdBanner />
    </ScreenView>
  );
}
