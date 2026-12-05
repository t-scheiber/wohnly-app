import { View, Text } from "react-native";
import { Link, Stack } from "expo-router";
import { useTranslation } from "react-i18next";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";

export default function NotFoundScreen() {
  const { t } = useTranslation();
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];

  return (
    <>
      <Stack.Screen options={{ title: t("notFound.title", "Not found") }} />
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: colors.background, padding: 24 }}>
        <Text accessibilityRole="header" style={{ fontSize: 20, fontWeight: "bold", color: colors.text, marginBottom: 8, textAlign: "center" }}>
          {t("notFound.heading", "This page doesn't exist")}
        </Text>
        <Link href="/" style={{ color: colors.primary, fontSize: 16, paddingVertical: 12 }}>
          {t("notFound.goHome", "Go to home")}
        </Link>
      </View>
    </>
  );
}
