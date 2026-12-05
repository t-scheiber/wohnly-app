import { useEffect, useState } from "react";
import { ActivityIndicator, View, type ViewStyle } from "react-native";
import { useTranslation } from "react-i18next";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";

/** Loads that finish faster than this never show a spinner, so it can't flash. */
export const SPINNER_DELAY_MS = 300;

interface SpinnerProps {
  size?: "small" | "large";
  fullScreen?: boolean;
  style?: ViewStyle;
  /** Wait this long before showing the indicator. Pass 0 to show at once. */
  delayMs?: number;
}

export function Spinner({ size = "large", fullScreen, style, delayMs = SPINNER_DELAY_MS }: SpinnerProps) {
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const { t } = useTranslation();
  const label = t("common.loading", "Loading");
  const [visible, setVisible] = useState(delayMs <= 0);

  useEffect(() => {
    if (delayMs <= 0) return;
    const timer = setTimeout(() => setVisible(true), delayMs);
    return () => clearTimeout(timer);
  }, [delayMs]);

  const indicator = visible ? (
    <ActivityIndicator size={size} color={colors.primary} style={fullScreen ? undefined : style} accessibilityLabel={label} />
  ) : null;

  if (fullScreen) {
    return (
      <View style={[{ flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: colors.background }, style]}>
        {indicator}
      </View>
    );
  }
  // Keep the indicator's footprint while waiting so nothing shifts when it appears.
  return indicator ?? <View style={[{ minHeight: size === "large" ? 36 : 20 }, style]} />;
}
