import { View, Text, Switch, Pressable, Image, Platform } from "react-native";
import { Alert } from "@/lib/utils/alert";
import { useTranslation } from "react-i18next";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import { ImagePlus, Trash2 } from "lucide-react-native";
import { Input } from "@/components/ui/Input";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useChoreRestockImage } from "@/lib/api/chore-planning";

export type PendingPhoto = { uri: string; base64: string } | null;

interface Props {
  choreId?: string;
  hasStoredPhoto: boolean;
  enabled: boolean;
  onEnabledChange: (v: boolean) => void;
  name: string;
  onNameChange: (v: string) => void;
  quantity: string;
  onQuantityChange: (v: string) => void;
  nameError?: string;
  photo: PendingPhoto;
  onPhotoChange: (p: PendingPhoto) => void;
  removePhoto: boolean;
  onRemovePhotoChange: (v: boolean) => void;
}

/**
 * Opt-in shopping automation for a chore like "Change the water filter":
 * when it's done, Wohnly asks whether that was the last spare.
 */
export function ChoreRestockFields(props: Props) {
  const colors = Colors[useColorScheme() ?? "light"];
  const { t } = useTranslation();
  const showStored = props.hasStoredPhoto && !props.removePhoto && !props.photo;
  const stored = useChoreRestockImage(props.choreId, props.enabled && showStored);
  const preview = props.photo?.uri ?? (showStored ? stored.data : null);

  const pick = async () => {
    try {
      const permission = Platform.OS === "ios" ? { granted: true } : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(t("common.permissionNeeded", "Permission needed"), t("expenses.attachments.photoPermission", "Please allow access to your photos."));
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.7 });
      const asset = result.canceled ? null : result.assets[0];
      if (!asset) return;
      // A reference photo only needs to show which item to buy, so keep it small.
      const small = await ImageManipulator.manipulateAsync(
        asset.uri,
        [{ resize: { width: Math.min(asset.width ?? 640, 640) } }],
        { compress: 0.6, format: ImageManipulator.SaveFormat.JPEG, base64: true },
      );
      if (!small.base64) return;
      props.onPhotoChange({ uri: small.uri, base64: small.base64 });
      props.onRemovePhotoChange(false);
    } catch {
      Alert.alert(t("common.error"), t("chorePlanning.photoFailed"));
    }
  };

  return (
    <View style={{ backgroundColor: colors.card, padding: 14, borderRadius: 10, borderWidth: 1, borderColor: colors.border, marginBottom: 12, gap: 10 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <View style={{ flex: 1, marginRight: 12 }}>
          <Text style={{ fontSize: 15, fontWeight: "600", color: colors.text }}>{t("chorePlanning.restockToggle")}</Text>
          <Text style={{ fontSize: 13, color: colors.textSecondary, marginTop: 2 }}>{t("chorePlanning.restockHint")}</Text>
        </View>
        <Switch
          value={props.enabled}
          onValueChange={props.onEnabledChange}
          accessibilityLabel={t("chorePlanning.restockToggle")}
          trackColor={{ false: colors.border, true: colors.primary }}
          thumbColor="#fff"
        />
      </View>

      {props.enabled && (
        <>
          <Input
            label={t("chorePlanning.restockItem")}
            placeholder={t("chorePlanning.restockItemPlaceholder")}
            value={props.name}
            onChangeText={props.onNameChange}
            error={props.nameError}
          />
          <Input
            label={t("chorePlanning.restockQuantity")}
            placeholder={t("shopping.quantityPlaceholder")}
            value={props.quantity}
            onChangeText={props.onQuantityChange}
          />
          <Text style={{ fontSize: 14, fontWeight: "500", color: colors.text }}>{t("chorePlanning.restockPhoto")}</Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            {preview ? (
              <Image source={{ uri: preview }} style={{ width: 72, height: 72, borderRadius: 10, backgroundColor: colors.muted }} accessibilityLabel={t("chorePlanning.referencePhoto")} />
            ) : null}
            <Pressable onPress={pick} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44 }}>
              <ImagePlus size={18} color={colors.primary} />
              <Text style={{ color: colors.primary, fontWeight: "600" }}>{t(preview ? "chorePlanning.photoReplace" : "chorePlanning.photoAdd")}</Text>
            </Pressable>
            {preview ? (
              <Pressable
                onPress={() => { props.onPhotoChange(null); props.onRemovePhotoChange(props.hasStoredPhoto); }}
                accessibilityRole="button"
                accessibilityLabel={t("chorePlanning.photoRemove")}
                style={{ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" }}
              >
                <Trash2 size={18} color={colors.destructive} />
              </Pressable>
            ) : null}
          </View>
          <Text style={{ fontSize: 12, color: colors.textSecondary }}>{t("chorePlanning.photoPrivacy")}</Text>
        </>
      )}
    </View>
  );
}
