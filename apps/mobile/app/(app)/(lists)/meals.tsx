import { isKeyMissing } from "@/lib/crypto/not-linked-message";
import { useState, useCallback, useMemo } from "react";
import { View, Text, SectionList, Pressable, RefreshControl, ScrollView } from "react-native";
import { Alert } from "@/lib/utils/alert";
import { Stack } from "expo-router";
import { AppModal } from "@/components/ui/AppModal";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import { useMealPlans, useDeleteMealPlan, useAddMealToShopping } from "@/lib/api/queries";
import { AddMealForm } from "@/components/forms/AddMealForm";
import { MEAL_TYPES, MEAL_TYPE_ORDER } from "@/components/forms/mealTypes";
import SwipeableListItem from "@/components/list/SwipeableListItem";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTranslation } from "react-i18next";
import { Check, Plus, ShoppingCart, UtensilsCrossed } from "lucide-react-native";
import { startOfWeek, addDays, format } from "date-fns";
import type { MealPlan } from "@wohnly/shared";
import { useResponsiveLayout } from "@/lib/hooks/useResponsiveLayout";
import { confirmAction } from "@/lib/utils/confirm";
import { upperForLocale } from "@/lib/i18n/upper";

type Row = MealPlan & { _empty?: boolean };

export default function MealsScreen() {
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const { screenPadding } = useResponsiveLayout();

  // The form is either closed, open for a new meal on a day, or open to edit one.
  const [form, setForm] = useState<{ date?: Date; meal?: MealPlan | null } | null>(null);
  const [detail, setDetail] = useState<MealPlan | null>(null);
  const [addedIds, setAddedIds] = useState<Set<string>>(() => new Set());

  // Load this week + next week. Keep the window stable across renders.
  const weekStart = useMemo(() => startOfWeek(new Date(), { weekStartsOn: 1 }), []);
  const from = weekStart.toISOString();
  const to = addDays(weekStart, 14).toISOString();

  const { data, refetch, isLoading, error } = useMealPlans(from, to);
  const deleteMeal = useDeleteMealPlan();
  const addToShopping = useAddMealToShopping();

  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await refetch();
    setRefreshing(false);
  }, [refetch]);

  const todayKey = format(new Date(), "yyyy-MM-dd");

  // Group meals by date, ordered breakfast to snack within a day.
  const sections = useMemo(() => {
    const meals = data?.meals ?? [];
    const grouped = new Map<string, MealPlan[]>();

    for (const meal of meals) {
      const dateKey = format(new Date(meal.date), "yyyy-MM-dd");
      const list = grouped.get(dateKey) ?? [];
      list.push(meal);
      grouped.set(dateKey, list);
    }

    const result: { title: string; date: Date; dateKey: string; data: Row[] }[] = [];
    for (let i = 0; i < 14; i++) {
      const day = addDays(weekStart, i);
      const dateKey = format(day, "yyyy-MM-dd");
      const dayMeals = (grouped.get(dateKey) ?? []).sort(
        (a, b) => (MEAL_TYPE_ORDER[a.mealType] ?? 9) - (MEAL_TYPE_ORDER[b.mealType] ?? 9),
      );
      result.push({
        title: day.toLocaleDateString(locale, { weekday: "long", month: "short", day: "numeric" }),
        date: day,
        dateKey,
        data: dayMeals.length > 0 ? dayMeals : [{ id: `empty-${dateKey}`, _empty: true } as Row],
      });
    }

    return result;
  }, [data?.meals, weekStart, locale]);

  const ingredientCount = (meal: MealPlan) => meal.ingredients?.length ?? 0;

  const handleAddToShopping = (meal: MealPlan) => {
    const count = ingredientCount(meal);
    if (count === 0) {
      Alert.alert(t("meals.title"), t("meals.noIngredients"));
      return;
    }
    addToShopping.mutate(meal, {
      // The button turns into a check mark, so no success alert is needed.
      onSuccess: () => setAddedIds((prev) => new Set(prev).add(meal.id)),
      onError: (err) =>
        Alert.alert(
          t("common.errorTitle", "Error"),
          err instanceof Error ? err.message : t("meals.addToShoppingFailed", "Could not add the ingredients. Try again."),
        ),
    });
  };

  const handleDelete = (meal: MealPlan) => {
    confirmAction(
      t("meals.deleteMealTitle", { defaultValue: "Delete \"{{title}}\"?", title: meal.title }),
      t("meals.deleteMealBody", "This removes the meal for everyone in the household."),
      () => {
        deleteMeal.mutate(meal.id);
        setDetail(null);
      },
    );
  };

  const ShoppingButton = ({ meal }: { meal: MealPlan }) => {
    const added = addedIds.has(meal.id);
    const busy = addToShopping.isPending && addToShopping.variables?.id === meal.id;
    return (
      <Pressable
        onPress={() => handleAddToShopping(meal)}
        disabled={added || busy}
        accessibilityRole="button"
        accessibilityLabel={added ? t("meals.addedToShoppingShort", "Added to shopping list") : t("meals.addToShopping")}
        accessibilityState={{ disabled: added || busy, busy }}
        style={({ pressed }) => ({
          backgroundColor: colors.muted,
          borderRadius: 8,
          minWidth: 44,
          minHeight: 44,
          alignItems: "center",
          justifyContent: "center",
          opacity: pressed ? 0.7 : 1,
        })}
      >
        {added ? <Check size={18} color={colors.success} /> : <ShoppingCart size={18} color={colors.success} />}
      </Pressable>
    );
  };

  const renderMeal = ({ item, section }: { item: Row; section: { date: Date } }) => {
    if (item._empty) {
      return (
        <Pressable
          onPress={() => setForm({ date: section.date })}
          accessibilityRole="button"
          accessibilityLabel={t("meals.planForDay", { defaultValue: "Plan a meal for {{day}}", day: section.date.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" }) })}
          style={({ pressed }) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            minHeight: 44,
            paddingHorizontal: 14,
            borderRadius: 12,
            marginBottom: 8,
            backgroundColor: pressed ? colors.muted : "transparent",
          })}
        >
          <Plus size={16} color={colors.textSecondary} />
          <Text style={{ fontSize: 14, color: colors.textSecondary }}>{t("meals.empty")}</Text>
        </Pressable>
      );
    }

    const type = MEAL_TYPES.find((m) => m.value === item.mealType);
    const TypeIcon = type?.Icon ?? UtensilsCrossed;
    const count = ingredientCount(item);

    return (
      <SwipeableListItem
        onDelete={() => deleteMeal.mutate(item.id)}
        onPress={() => setDetail(item)}
        deleteConfirmTitle={t("meals.deleteMealTitle", { defaultValue: "Delete \"{{title}}\"?", title: item.title })}
        deleteConfirmMessage={t("meals.deleteMealBody", "This removes the meal for everyone in the household.")}
      >
        <View style={{
          backgroundColor: colors.card,
          borderRadius: 12,
          padding: 14,
          marginBottom: 8,
          borderWidth: 1,
          borderColor: colors.border,
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
        }}>
          <TypeIcon size={20} color={colors.textSecondary} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={2} style={{ fontSize: 16, fontWeight: "600", color: colors.text }}>{item.title}</Text>
            <Text style={{ fontSize: 13, color: colors.textSecondary, marginTop: 2 }}>
              {t(`meals.${item.mealType}`, item.mealType)}
              {count ? ` · ${t("meals.ingredientCount", { defaultValue: "{{count}} ingredients", count })}` : ""}
              {item.recipe ? ` · ${t("meals.hasRecipe", "Recipe")}` : ""}
            </Text>
          </View>
          {count > 0 && <ShoppingButton meal={item} />}
        </View>
      </SwipeableListItem>
    );
  };

  const header = (
    <Stack.Screen
      options={{
        headerRight: () => (
          <Pressable
            onPress={() => setForm({ date: new Date() })}
            accessibilityRole="button"
            accessibilityLabel={t("meals.addMeal", "Plan a Meal")}
            hitSlop={8}
            style={({ pressed }) => ({ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.5 : 1 })}
          >
            <Plus size={24} color={colors.primary} />
          </Pressable>
        ),
      }}
    />
  );

  if (isLoading) {
    return (
      <>
        {header}
        <Spinner fullScreen />
      </>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      {header}
      {error && !data && (
        <View style={{ padding: screenPadding, gap: 12 }}>
          <Text style={{ color: colors.text, fontSize: 15 }}>
            {isKeyMissing(error)
              ? error.message
              : t("meals.loadError", "Meals could not be loaded. Check your connection and try again.")}
          </Text>
          <Button variant="outline" onPress={() => refetch()} style={{ alignSelf: "flex-start" }}>
            {t("common.retry")}
          </Button>
        </View>
      )}

      <SectionList keyboardShouldPersistTaps="handled"
        sections={sections}
        renderItem={renderMeal as any}
        renderSectionHeader={({ section }) => (
          <View style={{ paddingTop: 16, paddingBottom: 6, backgroundColor: colors.background }}>
            <Text accessibilityRole="header" style={{ fontSize: 15, fontWeight: "700", color: section.dateKey === todayKey ? colors.primary : colors.text }}>
              {section.dateKey === todayKey ? `${t("meals.today", "Today")} · ${section.title}` : section.title}
            </Text>
          </View>
        )}
        keyExtractor={(item: Row) => item.id}
        contentContainerStyle={{ paddingHorizontal: screenPadding, paddingBottom: 48 }}
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
        stickySectionHeadersEnabled={false}
      />

      {/* Meal details: recipe, ingredients and actions */}
      <AppModal visible={!!detail} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setDetail(null)}>
        {detail && (
          <View style={{ flex: 1, backgroundColor: colors.background }}>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, gap: 16 }}>
              <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
                <View style={{ flex: 1 }}>
                  <Text accessibilityRole="header" style={{ fontSize: 22, fontWeight: "700", color: colors.text }}>{detail.title}</Text>
                  <Text style={{ fontSize: 15, color: colors.textSecondary, marginTop: 4 }}>
                    {t(`meals.${detail.mealType}`, detail.mealType)} · {new Date(detail.date).toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" })}
                  </Text>
                </View>
                <Button variant="ghost" size="sm" onPress={() => setDetail(null)}>{t("common.done")}</Button>
              </View>

              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 13, fontWeight: "600", color: colors.textSecondary }}>{upperForLocale(t("meals.ingredients"))}</Text>
                {ingredientCount(detail) > 0 ? (
                  detail.ingredients!.map((ing, i) => (
                    <View key={`${ing.name}-${i}`} style={{ flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                      <Text style={{ flex: 1, fontSize: 16, color: colors.text }}>{ing.name}</Text>
                      {!!(ing.quantity || ing.unit) && (
                        <Text style={{ fontSize: 16, color: colors.textSecondary }}>{[ing.quantity, ing.unit].filter(Boolean).join(" ")}</Text>
                      )}
                    </View>
                  ))
                ) : (
                  <Text style={{ fontSize: 15, color: colors.textSecondary }}>{t("meals.noIngredientsYet", "No ingredients yet.")}</Text>
                )}
              </View>

              {!!detail.recipe && (
                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 13, fontWeight: "600", color: colors.textSecondary }}>{upperForLocale(t("meals.recipe", "Recipe"))}</Text>
                  <Text selectable style={{ fontSize: 16, lineHeight: 24, color: colors.text }}>{detail.recipe}</Text>
                </View>
              )}

              <View style={{ gap: 10, marginTop: 8 }}>
                {ingredientCount(detail) > 0 && (
                  <Button
                    onPress={() => handleAddToShopping(detail)}
                    disabled={addedIds.has(detail.id)}
                    loading={addToShopping.isPending}
                  >
                    {addedIds.has(detail.id) ? t("meals.addedToShoppingShort", "Added to shopping list") : t("meals.addToShopping")}
                  </Button>
                )}
                <Button
                  variant="outline"
                  onPress={() => {
                    const meal = detail;
                    setDetail(null);
                    setForm({ meal });
                  }}
                >
                  {t("common.edit")}
                </Button>
                <Button variant="ghost" onPress={() => handleDelete(detail)} textStyle={{ color: colors.destructive }}>
                  {t("common.delete")}
                </Button>
              </View>
            </ScrollView>
          </View>
        )}
      </AppModal>

      <AppModal visible={!!form} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setForm(null)}>
        <View style={{ flex: 1, backgroundColor: colors.background }}>
          {form && (
            <AddMealForm
              meal={form.meal}
              initialDate={form.date}
              onSuccess={() => setForm(null)}
              onCancel={() => setForm(null)}
            />
          )}
        </View>
      </AppModal>
    </View>
  );
}
