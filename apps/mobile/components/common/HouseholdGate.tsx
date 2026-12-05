import type { ReactNode } from "react";
import { View, Text } from "react-native";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { SafeAreaView } from "react-native-safe-area-context";
import { Home } from "lucide-react-native";
import { Button } from "@/components/ui/Button";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useHousehold } from "@/lib/hooks/useHousehold";

/**
 * Lists, Calendar and Finances need a household: the API answers
 * "No household" (400) for every call. Without this gate a new user saw an
 * endless spinner and an Add button that could only fail.
 */
export function HouseholdGate({ children }: { children: ReactNode }) {
  const { data: household } = useHousehold();
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const { t } = useTranslation();
  const router = useRouter();

  if (!household || household.hasHousehold) return <>{children}</>;

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 12 }}>
        <Home size={40} color={colors.textSecondary} />
        <Text
          accessibilityRole="header"
          style={{ fontSize: 20, fontWeight: "700", color: colors.text, textAlign: "center" }}
        >
          {t("dashboard.noHousehold")}
        </Text>
        <Text style={{ fontSize: 15, lineHeight: 21, color: colors.textSecondary, textAlign: "center", maxWidth: 420 }}>
          {t("household.gateDescription", "This part of Wohnly is shared with your household. Create one or join with an invite code first.")}
        </Text>
        <Button onPress={() => router.navigate("/(app)/(dashboard)")} style={{ marginTop: 8 }}>
          {t("household.gateAction", "Set up household")}
        </Button>
      </View>
    </SafeAreaView>
  );
}
