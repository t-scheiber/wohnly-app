import { Tabs } from "expo-router";
import { Platform } from "react-native";
import { Home, ListTodo, CalendarDays, DollarSign, Menu } from "lucide-react-native";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTranslation } from "react-i18next";
import { Colors } from "@/constants/Colors";
import { CommonActions } from "@react-navigation/native";
import { useKeyDistribution } from "@/lib/hooks/useKeyDistribution";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useResponsiveLayout } from "@/lib/hooks/useResponsiveLayout";
import { usePersonalKeyDistribution } from "@/lib/hooks/usePersonalKeyDistribution";
import { useWidgetSync } from "@/lib/hooks/useWidgetSync";
import { useEventReminders } from "@/lib/notifications/useEventReminders";

export default function AppLayout() {
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { isSmallPhone, contentSideInset } = useResponsiveLayout();

  // Encryption belongs to the signed-in app lifecycle, not the dashboard.
  // This keeps direct links and restored tabs ready after a cold start.
  useKeyDistribution();
  usePersonalKeyDistribution();

  // Home screen widgets and local event reminders follow the signed-in
  // household and clear themselves on sign-out.
  useWidgetSync();
  useEventReminders();

  // React Navigation counts hidden routes (chores, join) in its VoiceOver
  // label, so it read "Home, tab, 1 of 7". Count only the five visible tabs.
  const VISIBLE_TAB_COUNT = 5;
  const tabA11yLabel = (label: string, position: number) =>
    Platform.OS === "ios"
      ? t("tabs.a11yPosition", {
          defaultValue: "{{label}}, tab, {{position}} of {{count}}",
          label,
          position,
          count: VISIBLE_TAB_COUNT,
        })
      : undefined;

  return (
    <Tabs
      screenListeners={({ navigation, route }) => ({
        tabPress: (e) => {
          const state = navigation.getState();
          const currentRoute = state.routes[state.index];
          // If tapping the already-active tab, reset its nested stack to the first screen
          if (currentRoute.name === route.name && currentRoute.state?.index && currentRoute.state.index > 0) {
            e.preventDefault();
            navigation.dispatch(
              CommonActions.navigate({
                name: route.name,
                params: { screen: "index" },
              })
            );
          }
        },
      })}
      screenOptions={{
        // Native only: web already centers the app in a 600pt column.
        sceneStyle: {
          flex: 1,
          backgroundColor: colors.background,
          // Landscape iPhones and iPhone Duo put the camera and status bar on
          // a side edge, so tab content also keeps clear of side insets.
          paddingLeft: Platform.OS === "web" ? 0 : Math.max(contentSideInset, insets.left),
          paddingRight: Platform.OS === "web" ? 0 : Math.max(contentSideInset, insets.right),
        },
        // iOS: hiding the tab bar after the keyboard opens made each screen
        // taller by the tab bar's height after KeyboardAvoidingView had
        // measured it, which pushed the todo and shopping inputs under the
        // keyboard. The keyboard already covers the tab bar on iOS.
        tabBarHideOnKeyboard: Platform.OS !== "ios",
        tabBarActiveTintColor: colors.tabIconSelected,
        tabBarInactiveTintColor: colors.tabIconDefault,
        tabBarStyle: {
          backgroundColor: colors.background,
          borderTopColor: colors.border,
          borderTopWidth: 1,
          height:
            (Platform.OS === "web" ? (isSmallPhone ? 58 : 64) : 56) +
            Math.max(insets.bottom, Platform.OS === "web" ? 6 : 8),
          paddingBottom: Math.max(insets.bottom, Platform.OS === "web" ? 6 : 8),
          paddingTop: isSmallPhone ? 5 : 8,
        },
        // Five tabs share the width: larger names were cut off ("Calend…").
        tabBarAllowFontScaling: false,
        tabBarLabelStyle: {
          fontSize: isSmallPhone ? 10 : 11,
          fontWeight: "600",
        },
        headerStyle: {
          backgroundColor: colors.background,
        },
        headerTintColor: colors.text,
        headerShadowVisible: false,
        headerTitleStyle: {
          fontWeight: "700",
          fontSize: 18,
        },
      }}
    >
      <Tabs.Screen
        name="(dashboard)"
        options={{
          title: t("tabs.home"),
          tabBarAccessibilityLabel: tabA11yLabel(t("tabs.home"), 1),
          headerShown: false,
          tabBarIcon: ({ color, size }) => <Home size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="(lists)"
        options={{
          title: t("tabs.lists"),
          tabBarAccessibilityLabel: tabA11yLabel(t("tabs.lists"), 2),
          headerShown: false,
          tabBarIcon: ({ color, size }) => <ListTodo size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="(events)"
        options={{
          title: t("tabs.calendar"),
          tabBarAccessibilityLabel: tabA11yLabel(t("tabs.calendar"), 3),
          headerShown: false,
          tabBarIcon: ({ color, size }) => <CalendarDays size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="(finances)"
        options={{
          title: t("tabs.finances"),
          tabBarAccessibilityLabel: tabA11yLabel(t("tabs.finances"), 4),
          headerShown: false,
          tabBarIcon: ({ color, size }) => <DollarSign size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="(chores)"
        options={{
          href: null,
          headerShown: false,
        }}
      />
      <Tabs.Screen
        name="(more)"
        options={{
          title: t("tabs.more"),
          tabBarAccessibilityLabel: tabA11yLabel(t("tabs.more"), 5),
          headerShown: false,
          tabBarIcon: ({ color, size }) => <Menu size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="join"
        options={{
          href: null,
          // Without a title the header showed the raw route name "join".
          title: t("household.join"),
        }}
      />
    </Tabs>
  );
}
