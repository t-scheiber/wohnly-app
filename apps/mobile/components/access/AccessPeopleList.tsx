import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { ChevronRight, Crown, User } from "lucide-react-native";
import { Colors } from "@/constants/Colors";
import { useTheme } from "@/lib/hooks/useTheme";
import { useSetMemberRole } from "@/lib/api/queries";
import {
  canChangeRole,
  normaliseRole,
  wouldRemoveLastOwner,
  type HouseholdRole,
} from "@/lib/household/roles";
import { MemberRoleModal } from "./MemberRoleModal";
import { upperForLocale } from "@/lib/i18n/upper";

export type AccessMember = {
  id: string;
  userId: string;
  displayName: string | null;
  email: string | null;
  role: string; // "OWNER" | "MEMBER" (legacy values tolerated; only OWNER gets the crown)
  isCurrentUser?: boolean;
  nickname?: string | null;
};

function showError(title: string, message: string) {
  if (Platform.OS === "web") {
    window.alert(`${title}\n\n${message}`);
  } else {
    Alert.alert(title, message);
  }
}

export function AccessPeopleList({ members }: { members: AccessMember[] }) {
  const { t } = useTranslation();
  const { colorScheme } = useTheme();
  const colors = Colors[colorScheme];
  const setRole = useSetMemberRole();
  const [editing, setEditing] = useState<AccessMember | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  if (members.length === 0) return null;

  const viewer = members.find((m) => m.isCurrentUser);
  const nameOf = (m: AccessMember) => m.nickname || m.displayName || m.email || "—";

  const changeRole = (member: AccessMember, role: HouseholdRole) => {
    // The API only blocks this for an owner demoting themselves; the list
    // never offers that, but keep the rule here too.
    if (wouldRemoveLastOwner(members, member.id, role)) {
      showError(
        t("common.errorTitle", "Error"),
        t("access.roles.lastOwner", "A household needs at least one owner."),
      );
      return;
    }
    setNotice(null);
    setRole.mutate(
      { memberId: member.id, role },
      {
        onSuccess: () => {
          setNotice(
            role === "OWNER"
              ? t("access.roles.nowOwner", { defaultValue: "{{name}} is now an owner.", name: nameOf(member) })
              : t("access.roles.nowMember", { defaultValue: "{{name}} is now a member.", name: nameOf(member) }),
          );
        },
        onError: (err) => {
          showError(
            t("access.roles.changeFailedTitle", "Role not changed"),
            err instanceof Error && err.message
              ? err.message
              : t("access.roles.changeFailed", "The role could not be changed. Try again."),
          );
        },
      },
    );
  };

  return (
    <View>
      <Text style={[styles.section, { color: colors.textSecondary }]}>
        {upperForLocale(t("access.screen.people"))}
      </Text>
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {members.map((m, i) => {
          const isLast = i === members.length - 1;
          const isOwner = normaliseRole(m.role) === "OWNER";
          const Icon = isOwner ? Crown : User;
          const display = nameOf(m);
          const roleLabel = isOwner ? t("access.screen.roleOwner") : t("access.screen.roleMember");
          const editable = canChangeRole(viewer, m);
          const saving = setRole.isPending && setRole.variables?.memberId === m.id;

          const content = (
            <>
              <Icon size={18} color={isOwner ? "#d97706" : colors.textSecondary} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.name, { color: colors.text }]}>
                  {display}
                  {m.isCurrentUser && (
                    <Text style={[styles.you, { color: colors.textSecondary }]}>
                      {" "}
                      {t("access.screen.you")}
                    </Text>
                  )}
                </Text>
                {m.email && m.email !== display && (
                  <Text style={[styles.sub, { color: colors.textSecondary }]}>{m.email}</Text>
                )}
              </View>
              {saving ? (
                <ActivityIndicator size="small" color={colors.textSecondary} />
              ) : (
                <Text style={[styles.role, { color: editable ? colors.primary : colors.textSecondary }]}>
                  {roleLabel}
                </Text>
              )}
              {editable && <ChevronRight size={16} color={colors.textSecondary} />}
            </>
          );

          const rowStyle = [
            styles.row,
            !isLast && { borderBottomWidth: 1, borderBottomColor: colors.border },
          ];

          if (!editable) {
            return (
              <View key={m.id} style={rowStyle}>
                {content}
              </View>
            );
          }

          return (
            <Pressable
              key={m.id}
              onPress={() => setEditing(m)}
              disabled={setRole.isPending}
              accessibilityRole="button"
              accessibilityLabel={`${display}, ${roleLabel}`}
              accessibilityHint={t("access.roles.changeHint", "Changes this person's role")}
              accessibilityState={{ disabled: setRole.isPending, busy: saving }}
              style={({ pressed }) => [...rowStyle, pressed && { backgroundColor: colors.muted }]}
            >
              {content}
            </Pressable>
          );
        })}
      </View>
      {notice && (
        <Text
          accessibilityLiveRegion="polite"
          accessibilityRole="alert"
          style={[styles.notice, { color: colors.success }]}
        >
          {notice}
        </Text>
      )}
      <MemberRoleModal
        visible={!!editing}
        memberName={editing ? nameOf(editing) : ""}
        currentRole={normaliseRole(editing?.role)}
        onSelect={(role) => {
          if (editing) changeRole(editing, role);
        }}
        onClose={() => setEditing(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    fontSize: 13,
    fontWeight: "600",
    letterSpacing: 0.5,
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  card: { borderRadius: 12, borderWidth: 1, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, minHeight: 52 },
  name: { fontSize: 15, fontWeight: "500" },
  you: { fontSize: 13, fontWeight: "400" },
  sub: { fontSize: 12, marginTop: 2 },
  role: { fontSize: 13, fontWeight: "500" },
  notice: { fontSize: 13, marginTop: 8, paddingHorizontal: 4 },
});
