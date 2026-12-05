import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Check } from "lucide-react-native";
import { AppModal } from "@/components/ui/AppModal";
import { Colors } from "@/constants/Colors";
import { TITLE_MAX_FONT_SCALE } from "@/constants/typography";
import { useTheme } from "@/lib/hooks/useTheme";
import type { HouseholdRole } from "@/lib/household/roles";

export function MemberRoleModal({
  visible,
  memberName,
  currentRole,
  onSelect,
  onClose,
}: {
  visible: boolean;
  memberName: string;
  currentRole: HouseholdRole;
  onSelect: (role: HouseholdRole) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { colorScheme } = useTheme();
  const colors = Colors[colorScheme];

  const options: { value: HouseholdRole; label: string; description: string }[] = [
    {
      value: "OWNER",
      label: t("access.screen.roleOwner"),
      description: t(
        "access.roles.ownerDescription",
        "Can invite people, approve new devices and change roles.",
      ),
    },
    {
      value: "MEMBER",
      label: t("access.screen.roleMember"),
      description: t(
        "access.roles.memberDescription",
        "Can use everything the household shares.",
      ),
    },
  ];

  return (
    <AppModal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} accessible={false} style={styles.backdrop}>
        <Pressable
          onPress={() => {}}
          accessible={false}
          style={[styles.sheet, { backgroundColor: colors.card }]}
        >
          <Text
            maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE}
            accessibilityRole="header"
            style={[styles.title, { color: colors.text }]}
          >
            {t("access.roles.title", { defaultValue: "Role for {{name}}", name: memberName })}
          </Text>
          <ScrollView keyboardShouldPersistTaps="handled">
            {options.map((opt) => {
              const selected = opt.value === currentRole;
              return (
                <Pressable
                  key={opt.value}
                  onPress={() => {
                    onClose();
                    if (!selected) onSelect(opt.value);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${opt.label}. ${opt.description}`}
                  style={({ pressed }) => [
                    styles.option,
                    { borderTopColor: colors.border },
                    pressed && { backgroundColor: colors.muted },
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.optionLabel, { color: colors.text }]}>{opt.label}</Text>
                    <Text style={[styles.optionDescription, { color: colors.textSecondary }]}>
                      {opt.description}
                    </Text>
                  </View>
                  {selected && <Check size={20} color={colors.primary} />}
                </Pressable>
              );
            })}
          </ScrollView>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.cancel,
              { borderTopColor: colors.border },
              pressed && { backgroundColor: colors.muted },
            ]}
          >
            <Text style={[styles.cancelText, { color: colors.textSecondary }]}>
              {t("common.cancel")}
            </Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </AppModal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.4)",
    justifyContent: "center",
    alignItems: "center",
  },
  sheet: {
    borderRadius: 16,
    width: "85%",
    maxWidth: 400,
    maxHeight: "70%",
    overflow: "hidden",
  },
  title: { fontSize: 18, fontWeight: "700", padding: 20, paddingBottom: 8 },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 56,
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderTopWidth: 1,
  },
  optionLabel: { fontSize: 16, fontWeight: "600" },
  optionDescription: { fontSize: 13, marginTop: 2, lineHeight: 18 },
  cancel: { minHeight: 48, padding: 14, borderTopWidth: 1, alignItems: "center", justifyContent: "center" },
  cancelText: { fontSize: 16, fontWeight: "600" },
});
