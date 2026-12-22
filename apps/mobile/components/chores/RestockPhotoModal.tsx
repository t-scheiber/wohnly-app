import { View, Text, Pressable, Image, ActivityIndicator } from "react-native";
import { useTranslation } from "react-i18next";
import { AppModal } from "@/components/ui/AppModal";
import { Button } from "@/components/ui/Button";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useChoreRestockImage } from "@/lib/api/chore-planning";

interface Props {
  choreId: string | null;
  itemName?: string;
  onClose: () => void;
}

/** Shows the chore's reference photo, decrypted on this device. */
export function RestockPhotoModal({ choreId, itemName, onClose }: Props) {
  const colors = Colors[useColorScheme() ?? "light"];
  const { t } = useTranslation();
  const { data, isLoading, isError } = useChoreRestockImage(choreId);

  return (
    <AppModal visible={!!choreId} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable
        onPress={onClose}
        accessible={false}
        focusable={false}
        onAccessibilityEscape={onClose}
        style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "center", padding: 24 }}
      >
        <View style={{ backgroundColor: colors.card, borderRadius: 18, padding: 16, gap: 12, maxWidth: 480, width: "100%", alignSelf: "center" }}>
          <Text style={{ fontSize: 17, fontWeight: "700", color: colors.text }} accessibilityRole="header">
            {itemName ? `${t("chorePlanning.referencePhoto")}: ${itemName}` : t("chorePlanning.referencePhoto")}
          </Text>
          {isLoading && <ActivityIndicator color={colors.primary} />}
          {isError && <Text style={{ color: colors.destructive }}>{t("chorePlanning.photoLoadFailed")}</Text>}
          {data && (
            <Image
              source={{ uri: data }}
              resizeMode="contain"
              style={{ width: "100%", aspectRatio: 1, borderRadius: 12, backgroundColor: colors.muted }}
              accessibilityLabel={itemName ?? t("chorePlanning.referencePhoto")}
            />
          )}
          <Button variant="secondary" onPress={onClose}>{t("common.close", "Close")}</Button>
        </View>
      </Pressable>
    </AppModal>
  );
}
