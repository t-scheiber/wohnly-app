import { useState } from "react";
import { View, Text, TextInput, Pressable, Alert, Platform, ActivityIndicator } from "react-native";
import { Stack, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { authClient } from "@/lib/auth/client";
import { apiDelete } from "@/lib/api/client";
import { isTauri, clearTauriCookie } from "@/lib/auth/tauri";
import { clearDeviceKeys } from "@/lib/crypto/device-storage";
import { clearPersonalKeys } from "@/lib/crypto/personal-key-cache";
import { KeyboardAwareScrollView } from "@/components/ui/KeyboardAware";
import { useResponsiveLayout } from "@/lib/hooks/useResponsiveLayout";
import { TITLE_MAX_FONT_SCALE } from "@/constants/typography";
import { ENGLISH_DELETE_PHRASE, matchesConfirmPhrase } from "@/lib/utils/confirmPhrase";

const EMPHASIS_TOKEN = "%%EMPHASIS%%";

function splitAround(text: string): [string, string] | null {
  const i = text.indexOf(EMPHASIS_TOKEN);
  return i < 0 ? null : [text.slice(0, i), text.slice(i + EMPHASIS_TOKEN.length)];
}

export default function DeleteAccountScreen() {
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const router = useRouter();
  const { screenPadding, titleFontSize } = useResponsiveLayout();
  const { data: session } = authClient.useSession();
  const { t } = useTranslation();

  const [confirmText, setConfirmText] = useState("");
  const [loading, setLoading] = useState(false);
  const [deleted, setDeleted] = useState(false);

  const confirmPhrase = t("deleteAccount.confirmPhrase", ENGLISH_DELETE_PHRASE);
  // Accepts the phrase in the user's language or in English.
  const canDelete = matchesConfirmPhrase(confirmText, confirmPhrase);
  const permanentText = t("deleteAccount.permanentWarning", {
    defaultValue: "This action is {{emphasis}}. Once deleted, your data cannot be recovered.",
    emphasis: EMPHASIS_TOKEN,
  });
  const permanentParts = splitAround(permanentText);
  const typeToConfirmText = t("deleteAccount.typeToConfirm", {
    defaultValue: "Type {{phrase}} to confirm:",
    phrase: EMPHASIS_TOKEN,
  });
  const typeToConfirmParts = splitAround(typeToConfirmText);

  const handleDelete = async () => {
    if (!canDelete) return;

    const doDelete = async () => {
      setLoading(true);
      try {
        await apiDelete("/api/user/account");
        setDeleted(true);
        if (isTauri()) clearTauriCookie();
        await clearDeviceKeys();
        clearPersonalKeys();
        await authClient.signOut().catch(() => {});
        setTimeout(() => router.replace("/(auth)/sign-in"), 3000);
      } catch (err: unknown) {
        Alert.alert(t("common.errorTitle", "Error"), err instanceof Error ? err.message : t("deleteAccount.failed", "Failed to delete account"));
      } finally {
        setLoading(false);
      }
    };

    if (Platform.OS === "web") {
      if (confirm(t("deleteAccount.confirmWeb", "This action is permanent and cannot be undone. All your data will be permanently deleted. Are you sure?"))) {
        doDelete();
      }
    } else {
      Alert.alert(
        t("deleteAccount.confirmTitle", "Delete Account Permanently"),
        t("deleteAccount.confirmMessage", "This action is permanent and cannot be undone. All your data will be permanently deleted."),
        [
          { text: t("common.cancel"), style: "cancel" },
          { text: t("deleteAccount.deleteForever", "Delete Forever"), style: "destructive", onPress: doDelete },
        ]
      );
    }
  };

  if (deleted) {
    return (
      <>
        <Stack.Screen options={{ title: t("deleteAccount.deletedTitle", "Account Deleted") }} />
        <View style={{ flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: colors.background, padding: screenPadding }}>
          <Text maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE} style={{ fontSize: 48, marginBottom: 16 }}>✓</Text>
          <Text style={{ fontSize: 20, fontWeight: "bold", color: colors.text, marginBottom: 8 }}>{t("deleteAccount.deletedTitle", "Account Deleted")}</Text>
          <Text style={{ fontSize: 16, color: colors.textSecondary, textAlign: "center" }}>
            {t("deleteAccount.deletedBody", "Your account and all associated data have been permanently deleted. Redirecting...")}
          </Text>
        </View>
      </>
    );
  }

  return (
    <>
      <Stack.Screen options={{ title: t("settings.deleteAccount"), headerShown: true, headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.text }} />
      <KeyboardAwareScrollView trackWebViewport={false} style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: screenPadding, maxWidth: 600, alignSelf: "center", width: "100%" }}>
        <Text maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE} style={{ fontSize: titleFontSize, fontWeight: "bold", color: colors.destructive, marginBottom: 16 }}>
          {t("deleteAccount.heading", "Delete Your Account")}
        </Text>

        <Text style={{ fontSize: 16, lineHeight: 24, color: colors.textSecondary, marginBottom: 16 }}>
          {permanentParts ? (
            <>
              {permanentParts[0]}
              <Text style={{ fontWeight: "bold", color: colors.text }}>{t("deleteAccount.permanentEmphasis", "permanent and non-reversible")}</Text>
              {permanentParts[1]}
            </>
          ) : (
            permanentText
          )}
        </Text>

        <View style={{ backgroundColor: colors.destructive + "15", borderLeftWidth: 4, borderLeftColor: colors.destructive, padding: 16, borderRadius: 8, marginBottom: 24 }}>
          <Text style={{ fontSize: 15, fontWeight: "600", color: colors.destructive, marginBottom: 8 }}>{t("deleteAccount.listHeading", "The following will be permanently deleted:")}</Text>
          <Text style={{ fontSize: 14, lineHeight: 22, color: colors.text }}>
            {"\u2022"} {t("deleteAccount.itemAccount", "Your user account and profile")}{"\n"}
            {"\u2022"} {t("deleteAccount.itemLists", "All personal todos and shopping lists")}{"\n"}
            {"\u2022"} {t("deleteAccount.itemExpenses", "Your expense records and subscription data")}{"\n"}
            {"\u2022"} {t("deleteAccount.itemChores", "Your chore assignments and event attendances")}{"\n"}
            {"\u2022"} {t("deleteAccount.itemKeys", "All device keys and encryption data")}{"\n"}
            {"\u2022"} {t("deleteAccount.itemNotifications", "Push notification tokens and preferences")}{"\n"}
            {"\u2022"} {t("deleteAccount.itemNicknames", "Nicknames given to or by you")}{"\n"}
            {"\n"}{t("deleteAccount.lastMemberNote", "If you are the last member of a household, the entire household and all its shared data will also be deleted.")}
          </Text>
        </View>

        {session?.user?.email && (
          <Text style={{ fontSize: 14, color: colors.textSecondary, marginBottom: 16 }}>
            {t("deleteAccount.signedInAs", "Signed in as:")} <Text style={{ fontWeight: "600", color: colors.text }}>{session.user.email}</Text>
          </Text>
        )}

        <Text style={{ fontSize: 14, color: colors.textSecondary, marginBottom: 8 }}>
          {typeToConfirmParts ? (
            <>
              {typeToConfirmParts[0]}
              <Text style={{ fontWeight: "bold", color: colors.text }}>{confirmPhrase}</Text>
              {typeToConfirmParts[1]}
            </>
          ) : (
            typeToConfirmText
          )}
        </Text>

        <TextInput
          value={confirmText}
          onChangeText={setConfirmText}
          accessibilityLabel={t("deleteAccount.typeToConfirm", { defaultValue: "Type {{phrase}} to confirm:", phrase: confirmPhrase })}
          placeholder={confirmPhrase}
          placeholderTextColor={colors.textSecondary}
          autoCapitalize="none"
          autoCorrect={false}
          style={{
            backgroundColor: colors.card,
            borderWidth: 1,
            borderColor: canDelete ? colors.destructive : colors.border,
            borderRadius: 10,
            padding: 14,
            fontSize: 16,
            color: colors.text,
            marginBottom: 24,
          }}
        />

        <Pressable
          onPress={handleDelete}
          disabled={!canDelete || loading}
          accessibilityRole="button"
          accessibilityLabel={t("deleteAccount.permanentlyDelete", "Permanently Delete Account")}
          style={({ pressed }) => ({
            backgroundColor: canDelete ? colors.destructive : colors.muted,
            borderRadius: 10,
            padding: 16,
            alignItems: "center" as const,
            opacity: loading ? 0.7 : pressed ? 0.8 : 1,
          })}
        >
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={{ color: canDelete ? "#fff" : colors.textSecondary, fontSize: 16, fontWeight: "bold" }}>
              {t("deleteAccount.permanentlyDelete", "Permanently Delete Account")}
            </Text>
          )}
        </Pressable>

        <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={t("common.cancel")} style={({ pressed }) => ({ padding: 16, alignItems: "center" as const, marginTop: 8, opacity: pressed ? 0.7 : 1 })}>
          <Text style={{ color: colors.primary, fontSize: 16 }}>{t("common.cancel")}</Text>
        </Pressable>
      </KeyboardAwareScrollView>
    </>
  );
}
