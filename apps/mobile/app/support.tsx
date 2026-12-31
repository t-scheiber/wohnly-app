import { SUPPORT_EMAIL, sendFeedback } from "@/lib/utils/feedback";
import { View, Text, ScrollView, Platform, useWindowDimensions, TouchableOpacity } from "react-native";
import { Stack, Link } from "expo-router";
import { useTranslation } from "react-i18next";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { TITLE_MAX_FONT_SCALE } from "@/constants/typography";


function Section({ title, children, colors }: { title: string; children: React.ReactNode; colors: typeof Colors.light }) {
  return (
    <View style={{ marginBottom: 24 }}>
      <Text accessibilityRole="header" style={{ fontSize: 18, fontWeight: "700", color: colors.text, marginBottom: 8 }}>{title}</Text>
      {children}
    </View>
  );
}

function Paragraph({ children, colors }: { children: React.ReactNode; colors: typeof Colors.light }) {
  return (
    <Text style={{ fontSize: 15, lineHeight: 24, color: colors.textSecondary, marginBottom: 8 }}>
      {children}
    </Text>
  );
}

function Bullet({ children, colors }: { children: string; colors: typeof Colors.light }) {
  return (
    <View style={{ flexDirection: "row", paddingLeft: 12, marginBottom: 4 }}>
      <Text style={{ fontSize: 15, color: colors.textSecondary, marginRight: 8 }}>{"\u2022"}</Text>
      <Text style={{ fontSize: 15, lineHeight: 24, color: colors.textSecondary, flex: 1 }}>{children}</Text>
    </View>
  );
}

export default function SupportScreen() {
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const { width } = useWindowDimensions();
  const isWide = Platform.OS === "web" && width > 720;
  const { t } = useTranslation();

  return (
    <>
      <Stack.Screen options={{ title: t("support.title", "Support"), headerShown: Platform.OS !== "web" }} />
      <ScrollView keyboardShouldPersistTaps="handled"
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={{
          padding: 24,
          maxWidth: 720,
          width: "100%",
          alignSelf: "center",
          ...(isWide ? { paddingVertical: 48 } : {}),
        }}
      >
        {Platform.OS === "web" && (
          <Link href="/" style={{ color: colors.primary, fontSize: 15, marginBottom: 24 }}>
            &larr; {t("leaveHouseholdPage.returnHome", "Back to Wohnly")}
          </Link>
        )}

        <Text accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE} style={{ fontSize: 28, fontWeight: "800", color: colors.text, marginBottom: 4 }}>
          {t("support.title", "Support")}
        </Text>
        <Text style={{ fontSize: 14, color: colors.textSecondary, marginBottom: 32 }}>
          {t("support.subtitle", "We're here to help")}
        </Text>

        <Section title={t("help.gettingStarted", "Getting Started")} colors={colors}>
          <Paragraph colors={colors}>
            {t("support.intro", "Wohnly is a household management app that helps roommates and families coordinate shared expenses, chores, shopping lists, calendars, and tasks. Create or join a household, invite your members, and start collaborating.")}
          </Paragraph>
        </Section>

        <Section title={t("support.faqTitle", "Frequently Asked Questions")} colors={colors}>
          <Text style={{ fontSize: 16, fontWeight: "600", color: colors.text, marginBottom: 6, marginTop: 8 }}>
            {t("support.faqCreateHouseholdQ", "How do I create a household?")}
          </Text>
          <Paragraph colors={colors}>
            {t("support.faqCreateHouseholdA", "After signing in, tap 'Create Household' on the dashboard. Give your household a name and invite members by sharing the invite link from Settings.")}
          </Paragraph>

          <Text style={{ fontSize: 16, fontWeight: "600", color: colors.text, marginBottom: 6, marginTop: 16 }}>
            {t("support.faqInviteQ", "How do I invite members?")}
          </Text>
          <Paragraph colors={colors}>
            {t("support.faqInviteA", "Go to Settings and tap 'Invite Members'. Share the generated invite link with your household members via any messaging app.")}
          </Paragraph>

          <Text style={{ fontSize: 16, fontWeight: "600", color: colors.text, marginBottom: 6, marginTop: 16 }}>
            {t("support.faqSecureQ", "Is my data secure?")}
          </Text>
          <Paragraph colors={colors}>
            {t("support.faqSecureA", "Yes. What you add to your household, like item names, titles, notes, recipes and receipt photos, is end-to-end encrypted (E2EE), so our servers can't read it. Amounts, dates, categories and the names of households and members aren't end-to-end encrypted, so the server can work out balances. All communication uses HTTPS/TLS encryption.")}
          </Paragraph>

          <Text style={{ fontSize: 16, fontWeight: "600", color: colors.text, marginBottom: 6, marginTop: 16 }}>
            {t("support.faqSubscriptionsQ", "How does Wohnly Pro work?")}
          </Text>
          <Paragraph colors={colors}>
            {t("support.faqSubscriptionsA", "Wohnly Pro is a one-time purchase, not a subscription, so there's nothing to renew or cancel. On a new device, open Settings and tap 'Restore Purchases' to get Pro back. Payment goes through the App Store on iOS and Google Play on Android.")}
          </Paragraph>

          <Text style={{ fontSize: 16, fontWeight: "600", color: colors.text, marginBottom: 6, marginTop: 16 }}>
            {t("support.faqDeleteQ", "How do I delete my account?")}
          </Text>
          <Paragraph colors={colors}>
            {t("support.faqDeleteA", "Go to Settings and scroll to the bottom to find 'Delete Account'. This will permanently remove your account and all personal data from our systems.")}
          </Paragraph>
        </Section>

        <Section title={t("support.troubleshootingTitle", "Troubleshooting")} colors={colors}>
          <Bullet colors={colors}>{t("support.troubleLoading", "If the app is not loading, check your internet connection and try restarting the app.")}</Bullet>
          <Bullet colors={colors}>{t("support.troubleSignIn", "If you can't sign in, use the same button as the first time: 'Continue with Google' or 'Continue with Apple'. Wohnly has no password of its own, so there's nothing to reset. If you've lost access to that Google or Apple account, recover it with Google or Apple first. If you still can't get in, email us at the address below.")}</Bullet>
          <Bullet colors={colors}>{t("support.troubleNotifications", "If notifications are not working, check that notifications are enabled in your device settings.")}</Bullet>
          <Bullet colors={colors}>{t("support.troubleExpenses", "If expense calculations seem incorrect, make sure all members have the correct currency set in Settings.")}</Bullet>
        </Section>

        <Section title={t("support.contactTitle", "Contact Us")} colors={colors}>
          <Paragraph colors={colors}>
            {t("support.contactIntro", "If you need further assistance, please reach out to us:")}
          </Paragraph>
          <TouchableOpacity
            onPress={() => void sendFeedback()}
            accessibilityRole="link"
            accessibilityLabel={t("support.emailA11y", { defaultValue: "Email {{email}}", email: SUPPORT_EMAIL })}
          >
            <Text style={{ fontSize: 16, color: colors.primary, marginBottom: 8 }}>
              {SUPPORT_EMAIL}
            </Text>
          </TouchableOpacity>
          <Paragraph colors={colors}>
            {t("support.responseTime", "We aim to respond to all inquiries within 48 hours.")}
          </Paragraph>
        </Section>

        <Section title={t("support.appInfoTitle", "App Information")} colors={colors}>
          <Paragraph colors={colors}>
            {t("support.platforms", "Wohnly is available on iOS, Android, Windows, macOS, and the web.")}
          </Paragraph>
          <Paragraph colors={colors}>
            {t("support.developer", { defaultValue: "Developer: {{name}}", name: "Thomas Scheiber" })}
          </Paragraph>
        </Section>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 16, marginBottom: 48 }}>
          <Link href="/privacy-policy" style={{ color: colors.primary, fontSize: 15 }}>
            {t("common.privacyPolicy", "Privacy Policy")}
          </Link>
          <Text style={{ color: colors.textSecondary, fontSize: 15 }}>
            {"\u2022"}
          </Text>
          <Link href={"/terms-of-service" as any} style={{ color: colors.primary, fontSize: 15 }}>
            {t("common.termsOfService", "Terms of Service")}
          </Link>
        </View>
      </ScrollView>
    </>
  );
}
