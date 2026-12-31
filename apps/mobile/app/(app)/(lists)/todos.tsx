import { noteSomethingDone } from "@/lib/rating";
import { useState, useCallback, useMemo } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  TextInput,
  RefreshControl,
  Pressable,
  Platform,
} from "react-native";
import { Alert } from "@/lib/utils/alert";
import { AppModal } from "@/components/ui/AppModal";
import { useLiveRefresh } from "@/lib/hooks/useLiveRefresh";
import { ListEmpty } from "@/components/ui/ListEmpty";
import { useTodos, usePersonalTodos, useCreateTodo, useToggleTodo, useDeleteTodo, useUpdateTodo, useClearCompletedTodos, useHouseholdMembers } from "@/lib/api/queries";
import { MemberPicker } from "@/components/common/MemberPicker";
import { Avatar } from "@/components/ui/Avatar";
import { UserPlus } from "lucide-react-native";
import { AdBanner } from "@/components/common/AdBanner";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useSelectMode } from "@/hooks/useSelectMode";
import SwipeableListItem, { type RowAccessibility } from "@/components/list/SwipeableListItem";
import SelectModeBar from "@/components/list/SelectModeBar";
import ClearCompletedButton from "@/components/list/ClearCompletedButton";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { DatePicker } from "@/components/ui/DatePicker";
import { EditRowButton } from "@/components/lists/EditRowButton";
import { impactLight, notifySuccess } from "@/lib/utils/haptics";
import { useTranslation } from "react-i18next";
import type { Todo } from "@wohnly/shared";
import { KeyboardAwareView, KeyboardAwareScrollView } from "@/components/ui/KeyboardAware";
import { useResponsiveLayout } from "@/lib/hooks/useResponsiveLayout";
import { CONTROL_MAX_FONT_SCALE } from "@/constants/typography";

export default function TodosScreen() {
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const { t, i18n } = useTranslation();
  const { isSmallPhone: compact } = useResponsiveLayout();

  const [tab, setTab] = useState<"household" | "personal">("household");
  const [newTitle, setNewTitle] = useState("");

  // Edit modal state
  const [editTodo, setEditTodo] = useState<Todo | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDueDate, setEditDueDate] = useState<Date | undefined>(undefined);
  const [editAssigneeIds, setEditAssigneeIds] = useState<string[]>([]);

  // Assignees for the quick-add field (household todos only)
  const [newAssigneeIds, setNewAssigneeIds] = useState<string[]>([]);
  const [assignPickerOpen, setAssignPickerOpen] = useState(false);

  const householdTodos = useTodos();
  useLiveRefresh(["todos"]);
  const personalTodos = usePersonalTodos();
  const createTodo = useCreateTodo();
  const toggleTodo = useToggleTodo();
  const deleteTodo = useDeleteTodo();
  const updateTodo = useUpdateTodo();
  const clearCompleted = useClearCompletedTodos();
  const { data: membersData } = useHouseholdMembers();
  const members = useMemo(() => membersData?.members ?? [], [membersData]);

  // Assignees are member ids stored as plain relations next to the encrypted
  // title, so names come from the members list, never from the todo itself.
  const memberNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const m of members) {
      names.set(
        m.id,
        m.isCurrentUser
          ? t("settings.you", "You")
          : m.nickname || m.displayName || m.email || t("common.member", "Member"),
      );
    }
    return names;
  }, [members, t]);
  const assigneeNames = (todo: Todo) =>
    (todo.assignments ?? []).map(
      (a) =>
        memberNames.get(a.memberId) ??
        (a as { member?: { displayName?: string | null } }).member?.displayName ??
        t("common.member", "Member"),
    );

  const data = tab === "household" ? householdTodos : personalTodos;
  const todos = (tab === "household" ? householdTodos.data?.todos : personalTodos.data?.todos) ?? [];
  const pending = todos.filter((t) => !t.completed);
  const completed = todos.filter((t) => t.completed);
  const allTodos = [...pending, ...completed];

  const selectMode = useSelectMode();

  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await data.refetch();
    setRefreshing(false);
  }, [data]);

  const handleAdd = async () => {
    if (!newTitle.trim() || createTodo.isPending) return;
    try {
      await createTodo.mutateAsync({
        title: newTitle.trim(),
        isPersonal: tab === "personal",
        assigneeIds:
          tab === "household" && newAssigneeIds.length > 0
            ? newAssigneeIds
            : undefined,
      });
      setNewTitle("");
      setNewAssigneeIds([]);
      notifySuccess();
    } catch (err) {
      Alert.alert(t("common.error"), err instanceof Error ? err.message : t("common.error"));
    }
  };

  const handleToggle = (todo: Todo) => {
    impactLight();
    toggleTodo.mutate(
      { ...todo, isPersonal: tab === "personal" },
      { onSuccess: () => { if (!todo.completed) void noteSomethingDone(); } },
    );
  };

  const handleDelete = (id: string) => {
    deleteTodo.mutate({ id, isPersonal: tab === "personal" });
  };

  const openEditModal = (todo: Todo) => {
    setEditTodo(todo);
    setEditTitle(todo.title);
    setEditDueDate(todo.dueDate ? new Date(todo.dueDate) : undefined);
    setEditAssigneeIds((todo.assignments ?? []).map((a) => a.memberId));
  };

  const handleSaveEdit = () => {
    if (!editTodo || !editTitle.trim()) return;
    updateTodo.mutate({
      id: editTodo.id,
      isPersonal: tab === "personal",
      title: editTitle.trim(),
      // The description is encrypted together with the title; pass it on so
      // a title edit does not erase it.
      description: editTodo.description ?? undefined,
      dueDate: editDueDate ? editDueDate.toISOString() : null,
      assigneeIds: tab === "household" ? editAssigneeIds : undefined,
    }, { onSuccess: () => setEditTodo(null) });
  };

  const handleClearCompleted = () => {
    const completedIds = completed.map((t) => t.id);
    if (completedIds.length > 0) {
      clearCompleted.mutate({ ids: completedIds, isPersonal: tab === "personal" });
    }
  };

  const handleDeleteSelected = () => {
    selectMode.deleteSelected((id) => handleDelete(id));
  };

  const renderItem = ({ item }: { item: Todo }) => {
    const isSelected = selectMode.selectedIds.has(item.id);
    const assignees = tab === "household" ? assigneeNames(item) : [];
    const dueText = item.dueDate
      ? t("todos.due", { date: new Date(item.dueDate).toLocaleDateString(i18n.language) })
      : null;
    const assignedText =
      assignees.length > 0
        ? t("todos.assignedTo", "Assigned to {{names}}", { names: assignees.join(", ") })
        : null;
    const rowLabel = [item.title, dueText, assignedText].filter(Boolean).join(", ");

    const content = (row: RowAccessibility) => (
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          backgroundColor: colors.card,
          borderRadius: 12,
          padding: 16,
          marginBottom: 8,
          borderWidth: 1,
          borderColor: isSelected ? colors.primary : colors.border,
        }}
      >
        {/* Checkbox / Select checkbox */}
        {selectMode.isSelectMode ? (
          <TouchableOpacity
            onPress={() => selectMode.toggleItem(item.id)}
            // The text next to it is the same checkbox with the full label.
            accessible={false}
            focusable={false}
            importantForAccessibility="no"
            aria-hidden
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            style={{
              width: 24,
              height: 24,
              borderRadius: 12,
              borderWidth: 2,
              borderColor: isSelected ? colors.primary : colors.border,
              backgroundColor: isSelected ? colors.primary : "transparent",
              marginRight: 12,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {isSelected && <Text style={{ color: colors.primaryForeground, fontSize: 12 }}>✓</Text>}
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            onPress={() => handleToggle(item)}
            // The text next to it is the same checkbox with the full label.
            accessible={false}
            focusable={false}
            importantForAccessibility="no"
            aria-hidden
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            style={{
              width: 24,
              height: 24,
              borderRadius: 12,
              borderWidth: 2,
              borderColor: item.completed ? colors.success : colors.border,
              backgroundColor: item.completed ? colors.success : "transparent",
              marginRight: 12,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {item.completed && <Text style={{ color: colors.primaryForeground, fontSize: 12 }}>✓</Text>}
          </TouchableOpacity>
        )}

        {/* Todo text - tap to toggle, long press to edit */}
        <Pressable
          onPress={() => (selectMode.isSelectMode ? selectMode.toggleItem(item.id) : handleToggle(item))}
          onLongPress={selectMode.isSelectMode ? undefined : () => openEditModal(item)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: selectMode.isSelectMode ? isSelected : item.completed }}
          accessibilityLabel={rowLabel}
          accessibilityHint={selectMode.isSelectMode ? undefined : t("todos.editHint", "Long press to edit")}
          {...row}
          style={{ flex: 1 }}
        >
          <Text
            style={{
              fontSize: 16,
              color: item.completed ? colors.textSecondary : colors.text,
              textDecorationLine: item.completed ? "line-through" : "none",
            }}
          >
            {item.title}
          </Text>
          {dueText && (
            <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 2 }}>
              {dueText}
            </Text>
          )}
          {assignees.length > 0 && (
            <View
              style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 }}
            >
              <View style={{ flexDirection: "row" }}>
                {assignees.slice(0, 3).map((name, i) => (
                  <View
                    key={`${name}-${i}`}
                    style={{
                      marginLeft: i === 0 ? 0 : -6,
                      borderRadius: 11,
                      borderWidth: 1,
                      borderColor: colors.card,
                    }}
                  >
                    <Avatar name={name} size={20} />
                  </View>
                ))}
              </View>
              <Text
                numberOfLines={1}
                style={{ flex: 1, fontSize: 12, color: colors.textSecondary }}
              >
                {assignees.join(", ")}
              </Text>
            </View>
          )}
        </Pressable>

        {selectMode.isWeb && !selectMode.isSelectMode && (
          <EditRowButton title={item.title} onPress={() => openEditModal(item)} />
        )}
      </View>
    );

    // In select mode on web, no swipe needed
    if (selectMode.isSelectMode) {
      return content({});
    }

    return (
      <SwipeableListItem
        onDelete={() => handleDelete(item.id)}
        onEdit={() => openEditModal(item)}
        deleteConfirmTitle={t("todos.deleteTodo")}
        deleteConfirmMessage={t("todos.deleteConfirm")}
      >
        {content}
      </SwipeableListItem>
    );
  };

  return (
    <KeyboardAwareView
      style={{ flex: 1, backgroundColor: colors.background }}
    >
      {/* Tab switcher */}
      <View style={{ flexDirection: "row", padding: compact ? 12 : 16, gap: 8 }}>
        {(["household", "personal"] as const).map((key) => (
          <TouchableOpacity
            key={key}
            onPress={() => setTab(key)}
            accessibilityRole="button"
            accessibilityState={{ selected: tab === key }}
            style={{
              flex: 1,
              paddingVertical: 10,
              borderRadius: 8,
              backgroundColor: tab === key ? colors.primary : colors.muted,
              alignItems: "center",
            }}
          >
            <Text maxFontSizeMultiplier={CONTROL_MAX_FONT_SCALE}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
              style={{
                color: tab === key ? colors.primaryForeground : colors.text,
                fontWeight: "600",
                fontSize: compact ? 13 : 14,
              }}
            >
              {t(`todos.${key}`)}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Select mode bar (web only) */}
      <SelectModeBar
        isSelectMode={selectMode.isSelectMode}
        selectedCount={selectMode.selectedCount}
        onToggleSelectMode={selectMode.toggleSelectMode}
        onSelectAll={() => selectMode.selectAll(allTodos.map((t) => t.id))}
        onDeleteSelected={handleDeleteSelected}
        onCancel={selectMode.clearSelection}
        totalCount={allTodos.length}
      />

      {/* Todo list */}
      <FlatList
        data={allTodos}
        renderItem={renderItem}
        keyExtractor={(item: Todo) => item.id}
        contentContainerStyle={{ padding: 16, paddingTop: 0 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />
        }
        ListFooterComponent={
          <ClearCompletedButton
            completedCount={completed.length}
            onClear={handleClearCompleted}
          />
        }
        ListEmptyComponent={
          <ListEmpty
            loading={data.isLoading}
            error={!data.data && data.error}
            onRetry={() => data.refetch()}
            title={t("todos.empty")}
            description={t("todos.emptyDescription", "Add a task in the field below. Household todos are shared, personal ones only you can see.")}
          />
        }
      />

      {!editTodo && !assignPickerOpen && !newTitle && !selectMode.isSelectMode && <AdBanner />}

      {/* Quick add */}
      <View
        style={{
          flexDirection: "row",
          padding: compact ? 12 : 16,
          backgroundColor: colors.card,
          borderTopWidth: 1,
          borderTopColor: colors.border,
          gap: 8,
        }}
      >
        {tab === "household" && members.length > 1 && (
          <Pressable
            onPress={() => setAssignPickerOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={
              newAssigneeIds.length > 0
                ? t("todos.assignedCount", {
                    count: newAssigneeIds.length,
                    defaultValue_one: "Assigned to {{count}} person",
                    defaultValue_other: "Assigned to {{count}} people",
                  })
                : t("todos.assign", "Assign to someone")
            }
            accessibilityHint={t("todos.assignHint", "Choose who should do this todo")}
            style={({ pressed }) => ({
              width: 44,
              minHeight: 44,
              borderRadius: 8,
              borderWidth: 1,
              borderColor: newAssigneeIds.length > 0 ? colors.primary : colors.border,
              backgroundColor: colors.background,
              alignItems: "center" as const,
              justifyContent: "center" as const,
              opacity: pressed ? 0.8 : 1,
            })}
          >
            <UserPlus
              size={20}
              color={newAssigneeIds.length > 0 ? colors.primary : colors.textSecondary}
            />
            {newAssigneeIds.length > 0 && (
              <View
                style={{
                  position: "absolute",
                  top: -6,
                  right: -6,
                  minWidth: 18,
                  height: 18,
                  borderRadius: 9,
                  paddingHorizontal: 4,
                  backgroundColor: colors.primary,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text
                  maxFontSizeMultiplier={CONTROL_MAX_FONT_SCALE}
                  style={{ color: colors.primaryForeground, fontSize: 11, fontWeight: "700" }}
                >
                  {newAssigneeIds.length}
                </Text>
              </View>
            )}
          </Pressable>
        )}
        <TextInput
          placeholder={t("todos.addTodo")}
          accessibilityLabel={t("todos.addTodo")}
          placeholderTextColor={colors.textSecondary}
          value={newTitle}
          onChangeText={setNewTitle}
          onSubmitEditing={handleAdd}
          returnKeyType="done"
          style={{
            flex: 1,
            backgroundColor: colors.background,
            borderRadius: 8,
            padding: compact ? 10 : 12,
            // Keep 16px on mobile web to prevent Safari's focus zoom.
            fontSize: compact && Platform.OS !== "web" ? 15 : 16,
            color: colors.text,
            borderWidth: 1,
            borderColor: colors.border,
          }}
        />
        <Pressable
          onPress={handleAdd}
          disabled={!newTitle.trim()}
          accessibilityRole="button"
          accessibilityState={{ disabled: !newTitle.trim() }}
          style={({ pressed }) => ({
            backgroundColor: newTitle.trim() ? colors.primary : colors.muted,
            borderRadius: 8,
            paddingHorizontal: compact ? 12 : 16,
            paddingVertical: 10,
            justifyContent: "center" as const,
            opacity: pressed ? 0.8 : 1,
          })}
        >
          <Text
            numberOfLines={1}
            style={{
              color: newTitle.trim() ? colors.primaryForeground : colors.textSecondary,
              fontWeight: "600",
              fontSize: compact ? 14 : 16,
            }}
          >
            {t("common.add")}
          </Text>
        </Pressable>
      </View>

      {/* Edit modal */}
      <AppModal
        visible={!!editTodo}
        presentationStyle="pageSheet"
        animationType="slide"
        onRequestClose={() => setEditTodo(null)}
      >
        <KeyboardAwareScrollView
          style={{ backgroundColor: colors.background }}
          contentContainerStyle={{ padding: compact ? 16 : 24 }}
        >
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
            <Text style={{ fontSize: 20, fontWeight: "700", color: colors.text }}>{t("todos.editTodo")}</Text>
            <TouchableOpacity onPress={() => setEditTodo(null)} accessibilityRole="button" hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
              <Text style={{ fontSize: 16, color: colors.textSecondary }}>{t("common.cancel")}</Text>
            </TouchableOpacity>
          </View>

          <Input
            label={t("todos.titleLabel")}
            value={editTitle}
            onChangeText={setEditTitle}
            placeholder={t("todos.titlePlaceholder")}
            autoFocus
          />

          <DatePicker
            label={t("todos.dueDate")}
            value={editDueDate}
            onChange={setEditDueDate}
            placeholder={t("todos.noDueDate")}
            optional
            onClear={() => setEditDueDate(undefined)}
          />

          {tab === "household" && members.length > 1 && (
            <MemberPicker
              label={t("chores.assignTo", "Assign to")}
              members={members}
              selectedIds={editAssigneeIds}
              onSelectionChange={setEditAssigneeIds}
            />
          )}

          <Button
            onPress={handleSaveEdit}
            loading={updateTodo.isPending}
            disabled={!editTitle.trim()}
          >
            {t("common.save")}
          </Button>
        </KeyboardAwareScrollView>
      </AppModal>

      {/* Assignee picker for the quick-add field */}
      <AppModal
        visible={assignPickerOpen}
        presentationStyle="pageSheet"
        animationType="slide"
        onRequestClose={() => setAssignPickerOpen(false)}
      >
        <KeyboardAwareScrollView
          style={{ backgroundColor: colors.background }}
          contentContainerStyle={{ padding: compact ? 16 : 24 }}
        >
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <Text style={{ fontSize: 20, fontWeight: "700", color: colors.text }}>
              {t("chores.assignTo", "Assign to")}
            </Text>
            <TouchableOpacity
              onPress={() => setAssignPickerOpen(false)}
              accessibilityRole="button"
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <Text style={{ fontSize: 16, fontWeight: "600", color: colors.primary }}>
                {t("common.done", "Done")}
              </Text>
            </TouchableOpacity>
          </View>
          <Text style={{ fontSize: 14, color: colors.textSecondary, marginBottom: 12 }}>
            {t("todos.assignPickerHint", "The next todo you add goes to these people.")}
          </Text>
          <MemberPicker
            members={members}
            selectedIds={newAssigneeIds}
            onSelectionChange={setNewAssigneeIds}
          />
        </KeyboardAwareScrollView>
      </AppModal>
    </KeyboardAwareView>
  );
}
