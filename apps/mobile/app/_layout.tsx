import { clearHouseholdKeyMemory } from "@/lib/crypto/household-key-cache";
import { clearPersonalKeyMemory } from "@/lib/crypto/personal-key-cache";
import { isKeyMissing } from "@/lib/crypto/not-linked-message";
import { setActiveHouseholdId } from "@/lib/crypto/active-household";
import { ForceUpdateModal } from "@/components/app-update/ForceUpdateModal";
import { AlertHost } from "@/components/ui/AlertHost";
import { AppModal } from "@/components/ui/AppModal";
import { Colors } from "@/constants/Colors";
import i18n from "@/i18n";
import { createMutationCache } from "@/lib/api/report-failure";
import { api, apiPatch } from "@/lib/api/client";
import { confirmStripeAccess } from "@/lib/payments/stripe-return";
import type { UserEntitlements } from "@wohnly/shared";
import { authClient } from "@/lib/auth/client";
import { isTauri } from "@/lib/auth/tauri";
import { ensureDeviceRegistered } from "@/lib/crypto/e2ee-setup";
import { useTauriUpdater } from "@/lib/hooks/use-tauri-updater";
import { AD_QA_ENABLED } from "@/lib/ads";
import { useConsent } from "@/lib/hooks/useConsent";
import { useHousehold } from "@/lib/hooks/useHousehold";
import { useKeyReconciliation } from "@/lib/hooks/useKeyReconciliation";
import { useMinVersion } from "@/lib/hooks/useMinVersion";
import { useServerEvents } from "@/lib/hooks/useServerEvents";
import { ThemeContext, useTheme, useThemeProvider } from "@/lib/hooks/useTheme";
import { ProContext, useProProvider } from "@/lib/hooks/usePro";
import {
    addNotificationListeners,
    registerForPushNotifications,
} from "@/lib/notifications/setup";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { Slot, Stack, useRouter, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
    AppState,
    Platform,
    Pressable,
    Text,
    TextInput,
    View,
} from "react-native";
import { Alert } from "@/lib/utils/alert";
import { GestureHandlerRootView as _GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";

const GestureHandlerRootView = _GestureHandlerRootView as any;

function SessionQueryProvider({ children }: { children: React.ReactNode }) {
  const { data: session } = authClient.useSession();
  const userId = session?.user?.id ?? "anonymous";
  return <IdentityQueryProvider key={userId}>{children}</IdentityQueryProvider>;
}

function IdentityQueryProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => new QueryClient({
  mutationCache: createMutationCache(),
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60,
      // Asking again doesn't help a device that has no key yet.
      retry: (failures, error) => failures < 2 && !isKeyMissing(error),
    },
  },
}));
  useEffect(() => () => { setActiveHouseholdId(null); clearHouseholdKeyMemory(); clearPersonalKeyMemory(); void queryClient.cancelQueries(); queryClient.clear(); }, [queryClient]);
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

function NamePromptModal({
  colorScheme,
  onComplete,
}: {
  colorScheme: "light" | "dark";
  onComplete: () => void;
}) {
  const queryClient = useQueryClient();
  const colors = Colors[colorScheme];
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setSaving(true);
    try {
      await authClient.updateUser({ name: trimmed });
      try {
        await apiPatch("/api/members/me/display-name", {
          displayName: trimmed,
        });
      } catch {
        // The dashboard also falls back to the auth profile name now, so a
        // sync failure here should not block onboarding.
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["members"] }),
        queryClient.invalidateQueries({ queryKey: ["balances"] }),
        queryClient.invalidateQueries({ queryKey: ["leaderboard"] }),
      ]);
      onComplete();
    } catch (err: unknown) {
      Alert.alert(
        i18n.t("common.error"),
        err instanceof Error ? err.message : i18n.t("onboarding.saveNameFailed", "Could not save your name. Try again."),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppModal visible transparent animationType="fade" avoidKeyboard>
      <View
        style={{
          flex: 1,
          backgroundColor: "rgba(0,0,0,0.5)",
          justifyContent: "center",
          alignItems: "center",
        }}
      >
        <View
          style={{
            backgroundColor: colors.card,
            borderRadius: 20,
            width: "85%",
            maxWidth: 380,
            padding: 24,
          }}
        >
          <Text
            style={{
              fontSize: 22,
              fontWeight: "800",
              color: colors.text,
              textAlign: "center",
              marginBottom: 8,
            }}
          >
            {i18n.t("onboarding.namePromptTitle", "What's your name?")}
          </Text>
          <Text
            style={{
              fontSize: 15,
              color: colors.textSecondary,
              textAlign: "center",
              marginBottom: 20,
            }}
          >
            {i18n.t("onboarding.namePromptBody", "Your household members will see this name so they can identify you.")}
          </Text>
          <TextInput
            value={name}
            onChangeText={setName}
            accessibilityLabel={i18n.t("onboarding.yourName", "Your name")}
            placeholder={i18n.t("onboarding.yourName", "Your name")}
            textContentType="name"
            autoComplete="name"
            returnKeyType="done"
            placeholderTextColor={colors.textSecondary}
            autoFocus
            autoCapitalize="words"
            style={{
              backgroundColor: colors.background,
              borderWidth: 1,
              borderColor: colors.inputBorder,
              borderRadius: 12,
              padding: 16,
              fontSize: 16,
              color: colors.text,
              marginBottom: 16,
            }}
            onSubmitEditing={handleSave}
          />
          <Pressable
            onPress={handleSave}
            disabled={saving || !name.trim()}
            accessibilityRole="button"
            accessibilityLabel={saving ? i18n.t("common.saving", "Saving…") : i18n.t("common.continue", "Continue")}
            accessibilityState={{ disabled: saving || !name.trim(), busy: saving }}
            style={({ pressed }) => ({
              backgroundColor: colors.primary,
              borderRadius: 12,
              padding: 16,
              alignItems: "center" as const,
              opacity: saving || !name.trim() ? 0.5 : pressed ? 0.8 : 1,
            })}
          >
            <Text
              style={{
                color: colors.primaryForeground,
                fontSize: 16,
                fontWeight: "700",
              }}
            >
              {saving ? i18n.t("common.saving", "Saving…") : i18n.t("common.continue", "Continue")}
            </Text>
          </Pressable>
        </View>
      </View>
    </AppModal>
  );
}

function AuthGate({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const { data: session, isPending, error: sessionError } = authClient.useSession();
  const segments = useSegments();
  const router = useRouter();
  const { colorScheme } = useTheme();
  // Tracks which user dismissed the name prompt, so a new login resets it
  const [namePromptDismissedFor, setNamePromptDismissedFor] = useState<
    string | null
  >(null);
  // GDPR consent for AdMob. It waits until the account is confirmed free,
  // so paid and still-loading accounts never see the form or start the SDK.
  const pro = useProProvider();
  // Only an explicitly signed-out QA session can simulate a free account.
  // Never override a signed-in user's entitlement or a failed session check.
  const qaGuest = AD_QA_ENABLED && segments[0] === "admob-qa" &&
    !isPending && !sessionError && session === null;
  useConsent(pro.consentEligible || qaGuest);

  // Reset dismissal when the session user changes (new login) — done as a
  // render-time state adjustment (React docs pattern) instead of an effect.
  const [prevUserId, setPrevUserId] = useState(session?.user?.id);
  if (session?.user?.id !== prevUserId) {
    setPrevUserId(session?.user?.id);
    setNamePromptDismissedFor(null);
  }

  // Keep the return flag through the development effect remount, but wait
  // for the signed-in query client before consuming it.
  const checkoutReturn = useRef<string | null>(null);
  const userId = session?.user?.id;

  const { refreshStore } = pro;
  // A web checkout or refund can happen on a different device while this
  // account stays open. Refresh once per app, regardless of banner count.
  useEffect(() => {
    if (!userId) return;
    const refresh = () => {
      if (AppState.currentState === "active") {
        refreshStore();
        void queryClient.invalidateQueries({ queryKey: ["entitlements", userId] }, { cancelRefetch: false });
      }
    };
    const timer = setInterval(refresh, 5 * 60_000);
    const subscription = AppState.addEventListener("change", refresh);
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [queryClient, userId, refreshStore]);

  useEffect(() => {
    if (Platform.OS !== "web" || isTauri() || isPending || !userId) return;
    const url = new URL(window.location.href);
    const purchase = url.searchParams.get("purchase") ?? checkoutReturn.current;
    if (purchase !== "success" && purchase !== "cancelled") return;
    url.searchParams.delete("purchase");
    window.history.replaceState(window.history.state, "", url);
    if (purchase === "cancelled") return;

    checkoutReturn.current = purchase;
    const controller = new AbortController();
    const queryKey = ["entitlements", userId];
    void confirmStripeAccess(() => queryClient.fetchQuery({
      queryKey,
      queryFn: ({ signal }) => api<UserEntitlements>("/api/user/entitlements", { signal }),
      staleTime: 0,
      retry: false,
    }), controller.signal).then(confirmed => {
      if (controller.signal.aborted) return;
      checkoutReturn.current = null;
      if (confirmed) {
        Alert.alert("Wohnly Pro", i18n.t("settings.proWelcome", "Welcome to Wohnly Pro. Ads are now removed."));
      } else {
        void queryClient.invalidateQueries({ queryKey, refetchType: "none" });
      }
    });
    return () => controller.abort();
  }, [isPending, userId, queryClient]);

  // Stream server events — access/key/rotation notifications invalidate the
  // relevant React Query caches so surfaces A–D react in real time.
  useServerEvents(!!session?.user?.id);

  // On-foreground + 30-min re-query of key-state/access-requests in case SSE
  // missed a beat while backgrounded.
  const householdQ = useHousehold();
  useKeyReconciliation(
    session?.user?.id ? (householdQ.data?.householdId ?? undefined) : undefined,
  );

  // Force-update gate — polls /api/app/min-version; blocks the app if below.
  const { blocked: versionBlocked } = useMinVersion();

  useEffect(() => {
    if (isPending) return;

    const inAuthGroup = segments[0] === "(auth)";
    const first = segments[0] as string | undefined;
    const isPublicPage =
      first === "privacy-policy" ||
      first === "terms-of-service" ||
      first === "support" ||
      first === "leave-household" ||
      (first === "admob-qa" && AD_QA_ENABLED);

    if (!session && !inAuthGroup && !isPublicPage) {
      router.replace("/(auth)/sign-in");
    } else if (session && inAuthGroup) {
      router.replace("/(app)/(dashboard)");
    }
  }, [session, isPending, segments, router]);

  // Register device for E2EE and push notifications on all platforms
  useEffect(() => {
    if (!session?.user?.id) return;

    (async () => {
      try {
        await ensureDeviceRegistered();
      } catch {
        // Silent fail — device registration is best-effort
      }

      // Register the push token when permission already exists. The prompt
      // itself waits until the user has a household (see the dashboard).
      if (Platform.OS !== "web") {
        try {
          await registerForPushNotifications({ prompt: false });
        } catch {
          // Best-effort — user can enable later in settings
        }
      }
    })();
  }, [session?.user?.id]);

  // Emails and notifications are written in the language stored with the
  // account, so keep it the same as the app's.
  const storedLanguage = (session?.user as { lang?: string } | undefined)?.lang;
  const { i18n: appLanguage } = useTranslation();
  useEffect(() => {
    if (!session?.user?.id || !storedLanguage || storedLanguage === appLanguage.language) return;
    void authClient.updateUser({ lang: appLanguage.language } as Parameters<typeof authClient.updateUser>[0]).catch(() => {});
  }, [session?.user?.id, storedLanguage, appLanguage.language]);

  // Handle notification taps — navigate to settings for device approvals
  useEffect(() => {
    if (Platform.OS === "web" || !session?.user?.id) return;

    return addNotificationListeners(undefined, (response) => {
      const data = response.notification.request.content.data;
      if (data?.type === "device_approval" && data?.url) {
        router.push(data.url as any);
      }
    });
  }, [session?.user?.id, router]);

  if (isPending) return null;

  // Show name prompt if signed in but no name set
  const needsName =
    session?.user &&
    !session.user.name &&
    namePromptDismissedFor !== session.user.id;

  return (
    <ProContext.Provider value={pro}>
      {children}
      {needsName && (
        <NamePromptModal
          colorScheme={colorScheme}
          onComplete={() => setNamePromptDismissedFor(session?.user?.id ?? null)}
        />
      )}
      <ForceUpdateModal visible={versionBlocked} />
    </ProContext.Provider>
  );
}

export default function RootLayout() {
  const theme = useThemeProvider();
  const [webViewportHeight, setWebViewportHeight] = useState<number>();
  useTauriUpdater();

  // Web document language handling
  useEffect(() => {
    if (Platform.OS === "web") {
      document.documentElement.lang = i18n.language;
    }
  }, [i18n.language]);

  // Mobile browsers do not consistently resize the CSS layout viewport when
  // the software keyboard opens. Follow visualViewport so navigators and
  // bottom-anchored inputs stay inside the actually visible area.
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const viewport = window.visualViewport;
    const update = () =>
      setWebViewportHeight(Math.round(viewport?.height ?? window.innerHeight));
    update();
    viewport?.addEventListener("resize", update);
    window.addEventListener("resize", update);
    return () => {
      viewport?.removeEventListener("resize", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  if (!theme.loaded) return null;

  return (
    <ThemeContext.Provider
      value={{
        mode: theme.mode,
        colorScheme: theme.colorScheme,
        highContrast: theme.highContrast,
        setMode: theme.setMode,
      }}
    >
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider>
          {Platform.OS === "web" ? (
            <SessionQueryProvider>
              <AuthGate>
                <View
                  style={{
                    flex: webViewportHeight ? undefined : 1,
                    height: webViewportHeight,
                    minHeight: 0,
                    alignItems: "center",
                    backgroundColor: Colors[theme.colorScheme].background,
                  }}
                >
                  <View style={{ flex: 1, width: "100%", maxWidth: 600 }}>
                    <Slot />
                  </View>
                </View>
              </AuthGate>
            </SessionQueryProvider>
          ) : (
            <SessionQueryProvider>
              <AuthGate>
                <StatusBar
                  style={theme.colorScheme === "dark" ? "light" : "dark"}
                />
                {/* A stack (not a bare Slot) so pages opened from sign-in or
                    More (privacy, terms, support, delete account) get a
                    native header, a Back button and the back swipe. */}
                <Stack
                  screenOptions={{
                    headerShown: false,
                    headerStyle: { backgroundColor: Colors[theme.colorScheme].background },
                    headerTintColor: Colors[theme.colorScheme].text,
                    headerShadowVisible: false,
                    headerTitleStyle: { fontWeight: "700" },
                    headerBackButtonDisplayMode: "minimal",
                    contentStyle: { backgroundColor: Colors[theme.colorScheme].background },
                  }}
                >
                  <Stack.Screen name="privacy-policy" options={{ headerShown: true, title: i18n.t("common.privacyPolicy", "Privacy Policy") }} />
                  <Stack.Screen name="terms-of-service" options={{ headerShown: true, title: i18n.t("common.termsOfService", "Terms of Service") }} />
                  <Stack.Screen name="support" options={{ headerShown: true, title: i18n.t("support.title", "Support") }} />
                  <Stack.Screen name="delete-account" options={{ headerShown: true }} />
                  <Stack.Screen name="leave-household" options={{ headerShown: true }} />
                </Stack>
              </AuthGate>
            </SessionQueryProvider>
          )}
          {Platform.OS === "web" && <AlertHost />}
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </ThemeContext.Provider>
  );
}
