import { View, Text } from "react-native";
import { useTranslation } from "react-i18next";
import { Button } from "./Button";
import { Spinner } from "./Spinner";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { isKeyMissing } from "@/lib/crypto/not-linked-message";

interface ListEmptyProps {
  /** First load is still running: never show "empty" yet. */
  loading?: boolean;
  /** Why the load failed, when there is nothing cached to show. */
  error?: unknown;
  onRetry?: () => void;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
}

/**
 * The list body when there are no rows: a delayed spinner while the first
 * load runs, an error with Retry when it failed, otherwise the empty state.
 */
export function ListEmpty({ loading, error, onRetry, title, description, actionLabel, onAction }: ListEmptyProps) {
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const { t } = useTranslation();

  if (loading) {
    return (
      <View style={{ alignItems: "center", paddingVertical: 48 }}>
        <Spinner />
      </View>
    );
  }

  if (error) {
    return (
      <View style={{ alignItems: "center", paddingVertical: 48, paddingHorizontal: 24, gap: 16 }}>
        <Text style={{ fontSize: 16, color: colors.text, textAlign: "center", lineHeight: 22 }}>
          {isKeyMissing(error)
            ? error.message
            : t("common.loadFailed", "This list could not be loaded. Check your connection and try again.")}
        </Text>
        {onRetry && (
          <Button variant="outline" size="sm" onPress={onRetry}>
            {t("common.retry")}
          </Button>
        )}
      </View>
    );
  }

  return (
    <View style={{ alignItems: "center", paddingVertical: 48, paddingHorizontal: 24, gap: 8 }}>
      <Text style={{ fontSize: 17, fontWeight: "600", color: colors.text, textAlign: "center" }}>{title}</Text>
      {!!description && (
        <Text style={{ fontSize: 15, color: colors.textSecondary, textAlign: "center", lineHeight: 21, maxWidth: 420 }}>
          {description}
        </Text>
      )}
      {!!actionLabel && !!onAction && (
        <Button size="sm" onPress={onAction} style={{ marginTop: 8 }}>
          {actionLabel}
        </Button>
      )}
    </View>
  );
}
