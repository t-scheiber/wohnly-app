import { View, Text, TouchableOpacity } from "react-native";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";

interface MemberChoiceProps {
  label: string;
  members: { id: string; name: string; hint?: string }[];
  selectedId: string | undefined;
  onSelect: (id: string) => void;
}

/** Pick one household member, as a row of chips. */
export function MemberChoice({ label, members, selectedId, onSelect }: MemberChoiceProps) {
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={{ fontSize: 14, fontWeight: "500", color: colors.text, marginBottom: 6 }}>{label}</Text>
      <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {members.map((m) => {
          const selected = m.id === selectedId;
          return (
            <TouchableOpacity
              key={m.id}
              onPress={() => onSelect(m.id)}
              accessibilityRole="radio"
              accessibilityState={{ selected, checked: selected }}
              accessibilityLabel={m.hint ? `${m.name}, ${m.hint}` : m.name}
              style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 14, borderRadius: 8, backgroundColor: selected ? colors.primary : colors.muted }}
            >
              <Text style={{ color: selected ? colors.primaryForeground : colors.text, fontWeight: "600", fontSize: 14 }}>{m.name}</Text>
              {m.hint && (
                <Text style={{ color: selected ? colors.primaryForeground : colors.textSecondary, fontSize: 12 }}>{m.hint}</Text>
              )}
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}
