import { View, Text, TouchableOpacity, ScrollView } from "react-native";
import { Avatar } from "../ui/Avatar";
import { Checkbox } from "../ui/Checkbox";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTranslation } from "react-i18next";

interface Member {
  id: string;
  displayName: string | null;
  userId: string;
  isCurrentUser?: boolean;
}

interface MemberPickerProps {
  members: Member[];
  selectedIds: string[];
  onSelectionChange: (ids: string[]) => void;
  allowSelectAll?: boolean;
  label?: string;
}

export function MemberPicker({
  members,
  selectedIds,
  onSelectionChange,
  allowSelectAll = true,
  label,
}: MemberPickerProps) {
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const { t } = useTranslation();

  const allSelected = members.length > 0 && selectedIds.length === members.length;

  const toggleMember = (id: string) => {
    if (selectedIds.includes(id)) {
      onSelectionChange(selectedIds.filter((s) => s !== id));
    } else {
      onSelectionChange([...selectedIds, id]);
    }
  };

  const toggleAll = () => {
    if (allSelected) {
      onSelectionChange([]);
    } else {
      onSelectionChange(members.map((m) => m.id));
    }
  };

  return (
    <View style={{ marginBottom: 12 }}>
      {label && (
        <Text style={{ fontSize: 14, fontWeight: "500", color: colors.text, marginBottom: 8 }}>
          {label}
        </Text>
      )}
      {allowSelectAll && members.length > 1 && (
        <View style={{ paddingVertical: 8, marginBottom: 4 }}>
          <Checkbox checked={allSelected} onCheckedChange={toggleAll} label={t("memberPicker.allMembers", "All members")} />
        </View>
      )}
      <ScrollView keyboardShouldPersistTaps="handled" horizontal={false}>
        {members.map((member) => {
          const memberLabel = `${member.displayName ?? t("common.member", "Member")}${member.isCurrentUser ? ` (${t("settings.you", "You")})` : ""}`;
          const checked = selectedIds.includes(member.id);
          return (
            <TouchableOpacity
              key={member.id}
              onPress={() => toggleMember(member.id)}
              accessibilityRole="checkbox"
              accessibilityLabel={memberLabel}
              accessibilityState={{ checked }}
              style={{
                flexDirection: "row",
                alignItems: "center",
                paddingVertical: 8,
                minHeight: 44,
                gap: 10,
              }}
            >
              {/* Visual-only: the row itself is the accessible checkbox */}
              <View pointerEvents="none" importantForAccessibility="no-hide-descendants">
                <Checkbox checked={checked} onCheckedChange={() => toggleMember(member.id)} />
              </View>
              <Avatar name={member.displayName ?? "?"} size={28} />
              <Text style={{ fontSize: 15, color: colors.text }}>{memberLabel}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}
