import { Cookie, Moon, Sun, Sunrise, type LucideIcon } from "lucide-react-native";

/** Meal slots in the order of a day. Labels come from `meals.<value>`. */
export const MEAL_TYPES: { value: "breakfast" | "lunch" | "dinner" | "snack"; Icon: LucideIcon }[] = [
  { value: "breakfast", Icon: Sunrise },
  { value: "lunch", Icon: Sun },
  { value: "dinner", Icon: Moon },
  { value: "snack", Icon: Cookie },
];

export const MEAL_TYPE_ORDER: Record<string, number> = { breakfast: 0, lunch: 1, dinner: 2, snack: 3 };
