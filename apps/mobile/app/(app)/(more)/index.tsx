import { View, Text, Pressable, ScrollView } from "react-native";
import { useRouter } from "expo-router";
import { ScreenView } from "@/components/ui/ScreenView";
import { useTranslation } from "react-i18next";
import { Settings, HelpCircle, ChevronRight, ShieldCheck, FileText, Lock, LifeBuoy, MessageSquare, Share2, Star } from "lucide-react-native";
import { Colors } from "@/constants/Colors";
import { useTheme } from "@/lib/hooks/useTheme";
import { useResponsiveLayout } from "@/lib/hooks/useResponsiveLayout";
import { TITLE_MAX_FONT_SCALE } from "@/constants/typography";
import { sendFeedback } from "@/lib/utils/feedback";
import { useRatingUrl } from "@/lib/rating";
import { openUrl } from "@/lib/utils/open-url";
import { shareText } from "@/lib/utils/share-text";
import { upperForLocale } from "@/lib/i18n/upper";

interface MenuItemProps {
  icon: React.ReactNode;
  label: string;
  sublabel?: string;
  onPress: () => void;
  colors: (typeof Colors)["light"];
}

function MenuItem({ icon, label, sublabel, onPress, colors }: MenuItemProps) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={sublabel ? `${label}. ${sublabel}` : label}
      // Full-width rows highlight on press instead of fading or scaling.
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        padding: 16,
        minHeight: 56,
        backgroundColor: pressed ? colors.muted : colors.card,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
      })}
    >
      <View style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: colors.muted, alignItems: "center", justifyContent: "center", marginRight: 14 }}>
        {icon}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 16, fontWeight: "600", color: colors.text }}>{label}</Text>
        {sublabel && <Text style={{ fontSize: 13, color: colors.textSecondary, marginTop: 2 }}>{sublabel}</Text>}
      </View>
      <ChevronRight size={20} color={colors.textSecondary} />
    </Pressable>
  );
}

export default function MoreScreen() {
  const { colorScheme } = useTheme();
  const colors = Colors[colorScheme];
  const router = useRouter();
  const { t } = useTranslation();
  const { isSmallPhone, titleFontSize } = useResponsiveLayout();
  const ratingUrl = useRatingUrl();
  return (
    <ScreenView style={{ flex: 1, backgroundColor: colors.background }} edges={["top"]}>
      <ScrollView keyboardShouldPersistTaps="handled">
        {/* Header */}
        <View style={{ padding: isSmallPhone ? 16 : 20, paddingBottom: 12 }}>
          <Text accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE} style={{ fontSize: titleFontSize, fontWeight: "bold", color: colors.text }}>{t("more.title")}</Text>
        </View>

        {/* Settings section */}
        <View style={{ marginBottom: 24 }}>
          <Text accessibilityRole="header" style={{ fontSize: 13, fontWeight: "600", color: colors.textSecondary, paddingHorizontal: 20, paddingBottom: 8, letterSpacing: 0.5 }}>
            {upperForLocale(t("more.settings"))}
          </Text>
          <View style={{ borderRadius: 12, marginHorizontal: 16, overflow: "hidden" }}>
            <MenuItem
              icon={<Settings size={20} color={colors.textSecondary} />}
              label={t("more.settings")}
              sublabel={t("more.settingsSubtitle")}
              onPress={() => router.push("/(app)/(more)/settings")}
              colors={colors}
            />
            <MenuItem
              icon={<ShieldCheck size={20} color={colors.primary} />}
              label={t("access.menu.title")}
              sublabel={t("access.menu.subtitle")}
              onPress={() => router.push("/(app)/(more)/access" as any)}
              colors={colors}
            />
            <MenuItem
              icon={<HelpCircle size={20} color={colors.primary} />}
              label={t("help.helpAndTips")}
              sublabel={t("help.helpSubtitle")}
              onPress={() => router.push("/(app)/(more)/help" as any)}
              colors={colors}
            />
          </View>
        </View>

        {/* Legal and support: reachable while signed in (App Review 5.1.1(i), 1.5) */}
        <View style={{ marginBottom: 24 }}>
          <Text accessibilityRole="header" style={{ fontSize: 13, fontWeight: "600", color: colors.textSecondary, paddingHorizontal: 20, paddingBottom: 8, letterSpacing: 0.5 }}>
            {upperForLocale(t("more.legalAndSupport", "Support and legal"))}
          </Text>
          <View style={{ borderRadius: 12, marginHorizontal: 16, overflow: "hidden" }}>
            <MenuItem
              icon={<MessageSquare size={20} color={colors.primary} />}
              label={t("feedback.button")}
              sublabel={t("feedback.subtitle")}
              onPress={() => void sendFeedback()}
              colors={colors}
            />
            {ratingUrl && (
              <MenuItem
                icon={<Star size={20} color={colors.primary} />}
                label={t("more.rateApp")}
                sublabel={t("more.rateAppSubtitle")}
                onPress={() => void openUrl(ratingUrl).catch(() => {})}
                colors={colors}
              />
            )}
            <MenuItem
              icon={<Share2 size={20} color={colors.primary} />}
              label={t("more.shareApp")}
              sublabel={t("more.shareAppSubtitle")}
              onPress={() => void shareText(`${t("more.shareAppMessage")}\n\nhttps://wohnly.app`, t("more.linkCopied"))}
              colors={colors}
            />
            <MenuItem
              icon={<LifeBuoy size={20} color={colors.textSecondary} />}
              label={t("more.contactSupport", "Contact support")}
              sublabel={t("more.contactSupportSubtitle", "FAQ, troubleshooting and email")}
              onPress={() => router.push("/support" as any)}
              colors={colors}
            />
            <MenuItem
              icon={<Lock size={20} color={colors.textSecondary} />}
              label={t("common.privacyPolicy", "Privacy Policy")}
              onPress={() => router.push("/privacy-policy" as any)}
              colors={colors}
            />
            <MenuItem
              icon={<FileText size={20} color={colors.textSecondary} />}
              label={t("common.termsOfService", "Terms of Service")}
              onPress={() => router.push("/terms-of-service" as any)}
              colors={colors}
            />
          </View>
        </View>
      </ScrollView>
    </ScreenView>
  );
}
