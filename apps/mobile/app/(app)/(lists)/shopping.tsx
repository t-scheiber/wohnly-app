import { useState, useCallback } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  TextInput,
  RefreshControl,
  Pressable,
  Platform,
  ScrollView,
} from "react-native";
import { Alert } from "@/lib/utils/alert";
import { AppModal } from "@/components/ui/AppModal";
import { useLiveRefresh } from "@/lib/hooks/useLiveRefresh";
import { ListEmpty } from "@/components/ui/ListEmpty";
import { useShoppingList, usePersonalShoppingList, useCreateShoppingItem, useToggleShoppingItem, useDeleteShoppingItem, useUpdateShoppingItem, useClearCheckedShopping, useShoppingSuggestions, useChores } from "@/lib/api/queries";
import { AdBanner } from "@/components/common/AdBanner";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useSelectMode } from "@/hooks/useSelectMode";
import SwipeableListItem, { type RowAccessibility } from "@/components/list/SwipeableListItem";
import SelectModeBar from "@/components/list/SelectModeBar";
import ClearCompletedButton from "@/components/list/ClearCompletedButton";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { impactLight, notifySuccess } from "@/lib/utils/haptics";
import { useTranslation } from "react-i18next";
import type { ShoppingItem } from "@wohnly/shared";
import { KeyboardAwareView } from "@/components/ui/KeyboardAware";
import { useResponsiveLayout } from "@/lib/hooks/useResponsiveLayout";
import { CONTROL_MAX_FONT_SCALE } from "@/constants/typography";
import { RestockPhotoModal } from "@/components/chores/RestockPhotoModal";
import { ImageIcon } from "lucide-react-native";

export default function ShoppingScreen() {
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const { t } = useTranslation();
  const { isSmallPhone: compact } = useResponsiveLayout();

  const [tab, setTab] = useState<"household" | "personal">("household");
  const [newItem, setNewItem] = useState("");

  // Edit modal state
  const [editItem, setEditItem] = useState<ShoppingItem | null>(null);
  const [editName, setEditName] = useState("");
  const [editQuantity, setEditQuantity] = useState("");

  const householdList = useShoppingList();
  useLiveRefresh(["shopping"]);
  const personalList = usePersonalShoppingList();
  const createItem = useCreateShoppingItem();
  const toggleItem = useToggleShoppingItem();
  const deleteItem = useDeleteShoppingItem();
  const updateItem = useUpdateShoppingItem();
  const clearChecked = useClearCheckedShopping();

  // Items added by a chore's "last spare" answer can show that chore's reference photo.
  const { data: choresData } = useChores();
  const [photoItem, setPhotoItem] = useState<ShoppingItem | null>(null);
  const hasPhoto = (item: ShoppingItem) =>
    !!item.sourceChoreId && !!choresData?.chores.some((c) => c.id === item.sourceChoreId && c.hasRestockImage);

  const { data: suggestionsData } = useShoppingSuggestions();
  const suggestions = suggestionsData?.suggestions ?? [];

  const data = tab === "household" ? householdList : personalList;
  const items = data.data?.items ?? [];
  const unchecked = items.filter((i) => !i.checked);
  const checked = items.filter((i) => i.checked);
  const allItems = [...unchecked, ...checked];

  const selectMode = useSelectMode();

  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await data.refetch();
    setRefreshing(false);
  }, [data]);

  const handleAdd = async () => {
    if (!newItem.trim() || createItem.isPending) return;
    try {
      await createItem.mutateAsync({
        name: newItem.trim(),
        isPersonal: tab === "personal",
      });
      setNewItem("");
      notifySuccess();
    } catch (err) {
      Alert.alert(t("common.error"), err instanceof Error ? err.message : t("common.error"));
    }
  };

  const handleToggle = (item: ShoppingItem) => {
    impactLight();
    toggleItem.mutate(item);
  };

  const handleDelete = (id: string) => {
    deleteItem.mutate(id);
  };

  const openEditModal = (item: ShoppingItem) => {
    setEditItem(item);
    setEditName(item.name);
    setEditQuantity(item.quantity ?? "");
  };

  const handleSaveEdit = () => {
    if (!editItem || !editName.trim()) return;
    updateItem.mutate({
      id: editItem.id,
      name: editName.trim(),
      quantity: editQuantity.trim() || undefined,
      isPersonal: editItem.isPersonal,
    }, { onSuccess: () => setEditItem(null) });
  };

  const handleClearChecked = () => {
    const checkedIds = checked.map((i) => i.id);
    if (checkedIds.length > 0) {
      clearChecked.mutate(checkedIds);
    }
  };

  const handleDeleteSelected = () => {
    selectMode.deleteSelected((id) => deleteItem.mutate(id));
  };

  const renderItem = ({ item }: { item: ShoppingItem }) => {
    const isSelected = selectMode.selectedIds.has(item.id);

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
              borderRadius: 6,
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
              borderRadius: 6,
              borderWidth: 2,
              borderColor: item.checked ? colors.success : colors.border,
              backgroundColor: item.checked ? colors.success : "transparent",
              marginRight: 12,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {item.checked && <Text style={{ color: colors.primaryForeground, fontSize: 12 }}>✓</Text>}
          </TouchableOpacity>
        )}

        {/* Item text - tap to toggle, long press to edit */}
        <Pressable
          onPress={() => (selectMode.isSelectMode ? selectMode.toggleItem(item.id) : handleToggle(item))}
          onLongPress={selectMode.isSelectMode ? undefined : () => openEditModal(item)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: selectMode.isSelectMode ? isSelected : item.checked }}
          accessibilityLabel={[item.name, item.quantity].filter(Boolean).join(", ")}
          accessibilityHint={selectMode.isSelectMode ? undefined : t("shopping.editHint", "Long press to edit")}
          {...row}
          style={{ flex: 1 }}
        >
          <Text
            style={{
              fontSize: 16,
              color: item.checked ? colors.textSecondary : colors.text,
              textDecorationLine: item.checked ? "line-through" : "none",
            }}
          >
            {item.name}
          </Text>
        </Pressable>

        {item.quantity && (
          <Text
            // Part of the row label above.
            accessible={false}
            importantForAccessibility="no"
            aria-hidden
            style={{ fontSize: 14, color: colors.textSecondary }}
          >
            {item.quantity}
          </Text>
        )}

        {!selectMode.isSelectMode && hasPhoto(item) && (
          <Pressable
            onPress={() => setPhotoItem(item)}
            accessibilityRole="button"
            accessibilityLabel={`${t("chorePlanning.referencePhoto")}: ${item.name}`}
            style={{ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", marginLeft: 4, marginVertical: -12 }}
          >
            <ImageIcon size={18} color={colors.primary} />
          </Pressable>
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
        deleteConfirmTitle={t("shopping.deleteItem")}
        deleteConfirmMessage={t("shopping.deleteConfirm", { name: item.name })}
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
        onSelectAll={() => selectMode.selectAll(allItems.map((i) => i.id))}
        onDeleteSelected={handleDeleteSelected}
        onCancel={selectMode.clearSelection}
        totalCount={allItems.length}
      />

      {/* Smart suggestions */}
      {tab === "household" && suggestions.length > 0 && (
        <ScrollView keyboardShouldPersistTaps="handled"
          horizontal
          showsHorizontalScrollIndicator={false}
          // Same as the finances category row: without this the list below
          // squeezes the row and cuts the suggestion chips in half.
          style={{ flexGrow: 0, flexShrink: 0 }}
          contentContainerStyle={{ paddingHorizontal: 16, gap: 6, paddingBottom: 8 }}
        >
          {suggestions.map((s) => (
            <TouchableOpacity
              key={s.name}
              disabled={createItem.isPending}
              onPress={async () => {
                try {
                  await createItem.mutateAsync({ name: s.name, isPersonal: false });
                  notifySuccess();
                } catch {
                  Alert.alert(t("common.error"), t("common.saveFailed"));
                }
              }}
              accessibilityRole="button"
              accessibilityLabel={`${t("common.add")} ${s.name}`}
              style={{
                paddingVertical: 6,
                paddingHorizontal: 12,
                borderRadius: 16,
                backgroundColor: colors.muted,
                borderWidth: 1,
                borderColor: colors.border,
              }}
            >
              <Text style={{ fontSize: 13, color: colors.textSecondary, fontWeight: "500" }}>
                + {s.name}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}

      <FlatList
        data={allItems}
        renderItem={renderItem}
        keyExtractor={(item: ShoppingItem) => item.id}
        contentContainerStyle={{ padding: 16, paddingTop: 0 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />
        }
        ListFooterComponent={
          <ClearCompletedButton
            completedCount={checked.length}
            onClear={handleClearChecked}
            label={t("shopping.clearChecked")}
            confirmMessage={t("shopping.clearCheckedConfirm", {
              defaultValue: "Remove checked items ({{count}})?",
              count: checked.length,
            })}
          />
        }
        ListEmptyComponent={
          <ListEmpty
            loading={data.isLoading}
            error={!data.data && data.error}
            onRetry={() => data.refetch()}
            title={t("shopping.empty")}
            description={t("shopping.emptyDescription", "Add what you need in the field below. Everyone in the household sees the list update.")}
          />
        }
      />

      {!editItem && !photoItem && !newItem && !selectMode.isSelectMode && <AdBanner />}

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
        <TextInput
          placeholder={t("shopping.addItem")}
          accessibilityLabel={t("shopping.addItem")}
          placeholderTextColor={colors.textSecondary}
          value={newItem}
          onChangeText={setNewItem}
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
          disabled={!newItem.trim()}
          accessibilityRole="button"
          accessibilityState={{ disabled: !newItem.trim() }}
          style={({ pressed }) => ({
            backgroundColor: newItem.trim() ? colors.primary : colors.muted,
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
              color: newItem.trim() ? colors.primaryForeground : colors.textSecondary,
              fontWeight: "600",
              fontSize: compact ? 14 : 16,
            }}
          >
            {t("common.add")}
          </Text>
        </Pressable>
      </View>

      <RestockPhotoModal
        choreId={photoItem?.sourceChoreId ?? null}
        itemName={photoItem?.name}
        onClose={() => setPhotoItem(null)}
      />

      {/* Edit modal */}
      <AppModal
        visible={!!editItem}
        presentationStyle="pageSheet"
        animationType="slide"
        onRequestClose={() => setEditItem(null)}
      >
        <KeyboardAwareView
          trackWebViewport
          style={{ flex: 1, backgroundColor: colors.background, padding: compact ? 16 : 24 }}
        >
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
            <Text style={{ fontSize: 20, fontWeight: "700", color: colors.text }}>{t("shopping.editItem")}</Text>
            <TouchableOpacity onPress={() => setEditItem(null)} accessibilityRole="button" hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
              <Text style={{ fontSize: 16, color: colors.textSecondary }}>{t("common.cancel")}</Text>
            </TouchableOpacity>
          </View>

          <Input
            label={t("shopping.nameLabel")}
            value={editName}
            onChangeText={setEditName}
            placeholder={t("shopping.namePlaceholder")}
            autoFocus
          />

          <Input
            label={t("shopping.quantityLabel")}
            value={editQuantity}
            onChangeText={setEditQuantity}
            placeholder={t("shopping.quantityPlaceholder")}
          />

          <Button
            onPress={handleSaveEdit}
            loading={updateItem.isPending}
            disabled={!editName.trim()}
          >
            {t("common.save")}
          </Button>
        </KeyboardAwareView>
      </AppModal>
    </KeyboardAwareView>
  );
}
