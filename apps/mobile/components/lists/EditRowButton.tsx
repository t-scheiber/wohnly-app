import { Pressable } from "react-native";
import { Pencil } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";

/** On web and desktop a click ticks the row, and nobody finds the long press. */
export function EditRowButton({ title, onPress }: { title: string; onPress: () => void }) {
  const colors = Colors[useColorScheme() ?? "light"];
  const { t } = useTranslation();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${t("common.edit")}: ${title}`}
      style={({ pressed }) => ({
        width: 44,
        height: 44,
        marginVertical: -10,
        marginRight: -10,
        alignItems: "center" as const,
        justifyContent: "center" as const,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Pencil size={18} color={colors.textSecondary} />
    </Pressable>
  );
}
