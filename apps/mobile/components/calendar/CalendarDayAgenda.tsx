import { View, Text, ScrollView } from "react-native";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTranslation } from "react-i18next";
import SwipeableListItem from "@/components/list/SwipeableListItem";
import { useResponsiveLayout } from "@/lib/hooks/useResponsiveLayout";

export type CalendarItemType = "event" | "chore" | "subscription" | "device";

export interface CalendarItem {
  id: string;
  type: CalendarItemType;
  title: string;
  subtitle?: string;
  time?: string;
  allDay?: boolean;
  color?: string;
  done?: boolean;
}

interface CalendarDayAgendaProps {
  date: Date;
  items: CalendarItem[];
  /** Called when an event item is tapped for editing (event type only) */
  onEditItem?: (item: CalendarItem) => void;
  /** Called when an event item is swiped to delete (event type only) */
  onDeleteItem?: (item: CalendarItem) => void;
}

const TYPE_LABEL_KEYS: Record<CalendarItemType, { key: string; defaultValue: string }> = {
  event: { key: "calendar.typeEvent", defaultValue: "Event" },
  chore: { key: "calendar.typeChore", defaultValue: "Chore" },
  subscription: { key: "calendar.typeBill", defaultValue: "Bill" },
  device: { key: "calendar.typeCalendar", defaultValue: "Calendar" },
};

export function CalendarDayAgenda({ date, items, onEditItem, onDeleteItem }: CalendarDayAgendaProps) {
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const { t, i18n } = useTranslation();
  const { isSmallPhone, screenPadding } = useResponsiveLayout();

  const colorForType = (type: CalendarItemType): string => {
    switch (type) {
      case "event": return colors.calendarEvent;
      case "chore": return colors.calendarChore;
      case "subscription": return colors.calendarSubscription;
      case "device": return colors.calendarDevice;
    }
  };

  const renderItem = (item: CalendarItem) => {
    const itemContent = (
      <View
        style={{
          backgroundColor: colors.card,
          borderRadius: 10,
          padding: isSmallPhone ? 12 : 14,
          marginBottom: 8,
          borderWidth: 1,
          borderColor: colors.border,
          borderLeftWidth: 4,
          borderLeftColor: item.done ? colors.success : (item.color || colorForType(item.type)),
          opacity: item.done ? 0.7 : 1,
        }}
      >
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <Text style={{
            fontSize: 15,
            fontWeight: "600",
            color: item.done ? colors.textSecondary : colors.text,
            flex: 1,
            textDecorationLine: item.done ? "line-through" : "none",
          }}>
            {item.done ? "✓ " : ""}{item.title}
          </Text>
          <View style={{
            backgroundColor: item.done ? colors.success + "20" : colorForType(item.type) + "20",
            paddingHorizontal: 8,
            paddingVertical: 2,
            borderRadius: 6,
          }}>
            <Text style={{ fontSize: 11, fontWeight: "600", color: item.done ? colors.success : colorForType(item.type) }}>
              {item.done ? t("common.done") : t(TYPE_LABEL_KEYS[item.type].key, TYPE_LABEL_KEYS[item.type].defaultValue)}
            </Text>
          </View>
        </View>
        {(item.time || item.subtitle) && (
          <Text style={{ fontSize: 13, color: colors.textSecondary, marginTop: 4 }}>
            {item.allDay ? t("calendar.allDay", "All day") : item.time}
            {item.subtitle ? (item.time ? ` · ${item.subtitle}` : item.subtitle) : ""}
          </Text>
        )}
      </View>
    );

    // Only event-type items are editable/deletable from calendar
    if (item.type === "event") {
      return (
        <SwipeableListItem
          key={`${item.type}-${item.id}`}
          onDelete={() => onDeleteItem?.(item)}
          onPress={() => onEditItem?.(item)}
          deleteConfirmTitle={t("common.delete")}
          deleteConfirmMessage={t("calendar.deleteItemConfirm", { defaultValue: "Delete \"{{title}}\"?", title: item.title })}
          enabled={!!onDeleteItem}
        >
          {itemContent}
        </SwipeableListItem>
      );
    }

    return (
      <View key={`${item.type}-${item.id}`}>
        {itemContent}
      </View>
    );
  };

  return (
    <View style={{ flex: 1 }}>
      <Text style={{ fontSize: 15, fontWeight: "600", color: colors.textSecondary, paddingHorizontal: screenPadding, paddingVertical: 10 }}>
        {date.toLocaleDateString(i18n.language, { weekday: "long", day: "numeric", month: "long" })}
      </Text>

      {items.length === 0 ? (
        <View style={{ alignItems: "center", paddingVertical: 32 }}>
          <Text style={{ fontSize: 15, color: colors.textSecondary }}>{t("events.noEventsOnDay")}</Text>
        </View>
      ) : (
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: screenPadding, paddingBottom: 16 }}>
          {items.map(renderItem)}
        </ScrollView>
      )}
    </View>
  );
}
