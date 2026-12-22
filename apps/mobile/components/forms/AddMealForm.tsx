import { useState } from "react";
import { View, Text, Pressable, TextInput } from "react-native";
import { Alert } from "@/lib/utils/alert";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { DatePicker } from "../ui/DatePicker";
import { useCreateMealPlan, useUpdateMealPlan } from "@/lib/api/queries";
import type { MealPlan } from "@wohnly/shared";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTranslation } from "react-i18next";
import { Plus, Trash2 } from "lucide-react-native";
import { MEAL_TYPES } from "./mealTypes";
import { KeyboardAwareScrollView } from "../ui/KeyboardAware";


interface Ingredient {
  name: string;
  quantity: string;
}

interface AddMealFormProps {
  onSuccess?: () => void;
  onCancel?: () => void;
  initialDate?: Date;
  /** Edit this meal instead of creating a new one. */
  meal?: MealPlan | null;
}

export function AddMealForm({ onSuccess, onCancel, initialDate, meal }: AddMealFormProps) {
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const { t } = useTranslation();

  const isEdit = !!meal;
  const [title, setTitle] = useState(meal?.title ?? "");
  const [date, setDate] = useState<Date>(meal ? new Date(meal.date) : initialDate ?? new Date());
  const [mealType, setMealType] = useState<string>(meal?.mealType ?? "dinner");
  const [recipe, setRecipe] = useState(meal?.recipe ?? "");
  const [ingredients, setIngredients] = useState<Ingredient[]>(() => {
    const existing = (meal?.ingredients ?? []).map((i) => ({
      name: i.name,
      quantity: [i.quantity, i.unit].filter(Boolean).join(" "),
    }));
    return existing.length > 0 ? existing : [{ name: "", quantity: "" }];
  });
  const [fieldErrors, setFieldErrors] = useState<{ title?: string }>({});

  const createMeal = useCreateMealPlan();
  const updateMeal = useUpdateMealPlan();
  const saving = createMeal.isPending || updateMeal.isPending;

  const addIngredient = () => {
    setIngredients([...ingredients, { name: "", quantity: "" }]);
  };

  const removeIngredient = (index: number) => {
    setIngredients(ingredients.filter((_, i) => i !== index));
  };

  const updateIngredient = (index: number, field: keyof Ingredient, value: string) => {
    setIngredients(ingredients.map((ing, i) => i === index ? { ...ing, [field]: value } : ing));
  };

  const handleSubmit = async () => {
    if (!title.trim()) {
      setFieldErrors({ title: t("meals.enterTitle", "Please enter a meal title") });
      return;
    }

    try {
      const validIngredients = ingredients.filter((i) => i.name.trim());
      const input = {
        title: title.trim(),
        date: date.toISOString(),
        mealType,
        recipe: recipe.trim() || null,
        ingredients: validIngredients.length > 0
          ? validIngredients.map((i) => ({ name: i.name.trim(), quantity: i.quantity.trim() || undefined }))
          : null,
      };
      if (meal) await updateMeal.mutateAsync({ id: meal.id, ...input });
      else await createMeal.mutateAsync(input);
      onSuccess?.();
    } catch (err) {
      Alert.alert(
        t("common.errorTitle", "Error"),
        err instanceof Error ? err.message : t("meals.saveFailed", "Could not save the meal. Try again."),
      );
    }
  };

  return (
    <KeyboardAwareScrollView contentContainerStyle={{ padding: 16, gap: 8 }}>
      <Text accessibilityRole="header" style={{ fontSize: 20, fontWeight: "bold", color: colors.text, marginBottom: 8 }}>
        {isEdit ? t("meals.editMeal", "Edit meal") : t("meals.addMeal", "Plan a Meal")}
      </Text>

      <Input
        label={t("meals.titleLabel", "What are you making?")}
        placeholder={t("meals.titlePlaceholder", "e.g., Pasta Carbonara")}
        value={title}
        onChangeText={(v) => {
          setTitle(v);
          if (fieldErrors.title) setFieldErrors({});
        }}
        error={fieldErrors.title}
        autoFocus={!isEdit}
        returnKeyType="next"
      />

      <DatePicker label={t("common.date", "Date")} value={date} onChange={setDate} mode="date" />

      {/* Meal type */}
      <View style={{ marginBottom: 8 }}>
        <Text style={{ fontSize: 14, fontWeight: "500", color: colors.text, marginBottom: 6 }}>
          {t("meals.mealType", "Meal")}
        </Text>
        <View style={{ flexDirection: "row", gap: 8 }}>
          {MEAL_TYPES.map((mt) => (
            <Pressable
              key={mt.value}
              onPress={() => setMealType(mt.value)}
              accessibilityRole="button"
              accessibilityLabel={t(`meals.${mt.value}`)}
              accessibilityState={{ selected: mealType === mt.value }}
              style={({ pressed }) => ({
                flex: 1,
                minHeight: 52,
                paddingVertical: 8,
                borderRadius: 8,
                backgroundColor: mealType === mt.value ? colors.primary : colors.muted,
                alignItems: "center",
                justifyContent: "center",
                opacity: pressed ? 0.8 : 1,
              })}
            >
              <mt.Icon size={18} color={mealType === mt.value ? colors.primaryForeground : colors.textSecondary} />
              <Text style={{
                fontSize: 12,
                fontWeight: "600",
                color: mealType === mt.value ? colors.primaryForeground : colors.textSecondary,
                marginTop: 2,
              }}>
                {t(`meals.${mt.value}`)}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {/* Ingredients */}
      <View style={{ marginBottom: 8 }}>
        <Text style={{ fontSize: 14, fontWeight: "500", color: colors.text, marginBottom: 6 }}>
          {t("meals.ingredientsOptional", "Ingredients (optional)")}
        </Text>
        {ingredients.map((ing, i) => (
          <View key={i} style={{ flexDirection: "row", gap: 8, marginBottom: 6 }}>
            <TextInput
              value={ing.name}
              onChangeText={(v: string) => updateIngredient(i, "name", v)}
              accessibilityLabel={`${t("meals.ingredient", "Ingredient")} ${i + 1}`}
              placeholder={t("meals.ingredient", "Ingredient")}
              placeholderTextColor={colors.textSecondary}
              style={{
                flex: 2,
                backgroundColor: colors.background,
                borderWidth: 1,
                borderColor: colors.inputBorder,
                borderRadius: 8,
                paddingHorizontal: 10,
                paddingVertical: 8,
                minHeight: 44,
                fontSize: 15,
                color: colors.text,
              }}
            />
            <TextInput
              value={ing.quantity}
              onChangeText={(v: string) => updateIngredient(i, "quantity", v)}
              accessibilityLabel={`${t("meals.ingredientQuantity", "Quantity for ingredient")} ${i + 1}`}
              placeholder={t("meals.quantityPlaceholder", "Qty")}
              placeholderTextColor={colors.textSecondary}
              style={{
                flex: 1,
                backgroundColor: colors.background,
                borderWidth: 1,
                borderColor: colors.inputBorder,
                borderRadius: 8,
                paddingHorizontal: 10,
                paddingVertical: 8,
                minHeight: 44,
                fontSize: 15,
                color: colors.text,
              }}
            />
            <Pressable
              onPress={() => removeIngredient(i)}
              accessibilityRole="button"
              accessibilityLabel={`${t("meals.removeIngredient", "Remove ingredient")} ${i + 1}`}
              style={{ justifyContent: "center", alignItems: "center", minWidth: 44, minHeight: 44 }}
            >
              <Trash2 size={16} color={colors.destructive} />
            </Pressable>
          </View>
        ))}
        <Pressable
          onPress={addIngredient}
          accessibilityRole="button"
          accessibilityLabel={t("meals.addIngredient", "Add Ingredient")}
          style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 8, minHeight: 44 }}
        >
          <Plus size={16} color={colors.primary} />
          <Text style={{ color: colors.primary, fontWeight: "600", fontSize: 14 }}>{t("meals.addIngredient", "Add Ingredient")}</Text>
        </Pressable>
      </View>

      <Input
        label={t("meals.recipeLabel", "Recipe / Notes (optional)")}
        placeholder={t("meals.recipePlaceholder", "Add recipe link or cooking instructions...")}
        value={recipe}
        onChangeText={setRecipe}
        multiline
        numberOfLines={3}
        style={{ minHeight: 88, textAlignVertical: "top" }}
      />

      <View style={{ flexDirection: "row", gap: 12, marginTop: 8 }}>
        {onCancel && (
          <Button variant="ghost" onPress={onCancel} style={{ flex: 1 }}>
            {t("common.cancel")}
          </Button>
        )}
        <Button onPress={handleSubmit} loading={saving} style={{ flex: 2 }}>
          {isEdit ? t("common.save") : t("meals.addMealButton", "Add Meal")}
        </Button>
      </View>
    </KeyboardAwareScrollView>
  );
}
