import { Pressable } from "react-native";
import { useRouter } from "expo-router";
import { HelpCircle } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Colors } from "@/constants/Colors";
import { useTheme } from "@/lib/hooks/useTheme";
import { openInTab } from "@/lib/utils/tabNavigation";

export function HelpButton() {
  const { colorScheme } = useTheme();
  const colors = Colors[colorScheme];
  const router = useRouter();
  const { t } = useTranslation();

  return (
    <Pressable
      onPress={() => openInTab(router, "/(app)/(more)/help")}
      accessibilityRole="button"
      accessibilityLabel={t("more.help", "Help")}
      style={({ pressed }) => ({ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.5 : 1 })}
    >
      <HelpCircle size={22} color={colors.textSecondary} />
    </Pressable>
  );
}
