import { Stack } from "expo-router";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTranslation } from "react-i18next";
import { Colors } from "@/constants/Colors";
import { HouseholdGate } from "@/components/common/HouseholdGate";

export default function ListsLayout() {
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const { t } = useTranslation();

  return (
    <HouseholdGate>
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.text,
          headerShadowVisible: false,
          headerTitleStyle: { fontWeight: "700" },
          contentStyle: { flex: 1 },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false, title: t("tabs.lists") }} />
        <Stack.Screen name="todos" options={{ title: t("lists.todos") }} />
        <Stack.Screen name="shopping" options={{ title: t("lists.shopping") }} />
        <Stack.Screen name="meals" options={{ title: t("lists.mealPlan") }} />
        <Stack.Screen name="chores" options={{ title: t("chores.title") }} />
      </Stack>
    </HouseholdGate>
  );
}
