import { useState } from "react";
import { View, Text, TouchableOpacity, Linking } from "react-native";
import { Alert } from "@/lib/utils/alert";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Checkbox } from "../ui/Checkbox";
import { DatePicker } from "../ui/DatePicker";
import { MemberPicker } from "../common/MemberPicker";
import { useCreateEvent, useUpdateEvent, useHouseholdMembers } from "@/lib/api/queries";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTranslation } from "react-i18next";
import type { Event } from "@wohnly/shared";
import { KeyboardAwareScrollView } from "../ui/KeyboardAware";
import { CONTROL_MAX_FONT_SCALE } from "@/constants/typography";
import {
  initialReminderChoice,
  reminderChoicesFor,
  type ReminderChoice,
} from "@/lib/notifications/event-reminders";
import {
  requestNotificationPermission,
  supportsLocalReminders,
} from "@/lib/notifications/reminder-scheduler";
import { registerForPushNotifications } from "@/lib/notifications/setup";

type Visibility = "personal" | "household" | "custom";

interface AddEventFormProps {
  onSuccess?: () => void;
  onCancel?: () => void;
  editItem?: Event;
}

export function AddEventForm({ onSuccess, onCancel, editItem }: AddEventFormProps) {
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const { t } = useTranslation();

  const isEditing = !!editItem;

  const [title, setTitle] = useState(editItem?.title ?? "");
  const [description, setDescription] = useState(editItem?.description ?? "");
  const [location, setLocation] = useState(editItem?.location ?? "");
  const [startDate, setStartDate] = useState<Date | undefined>(
    editItem?.startDate ? new Date(editItem.startDate) : undefined
  );
  const [endDate, setEndDate] = useState<Date | undefined>(
    editItem?.endDate ? new Date(editItem.endDate) : undefined
  );
  const [allDay, setAllDay] = useState(editItem?.allDay ?? false);
  const [visibility, setVisibility] = useState<Visibility>(editItem?.visibility ?? "household");
  const [attendeeIds, setAttendeeIds] = useState<string[]>(
    editItem?.attendees?.map((a) => a.memberId) ?? []
  );
  const [fieldErrors, setFieldErrors] = useState<{ title?: string }>({});
  // The API stores a list of reminders per event. The form edits one; it only
  // sends a new list when the user changes it, so extra reminders set
  // elsewhere survive an unrelated edit.
  const [initialReminder] = useState<ReminderChoice>(() =>
    initialReminderChoice(editItem?.reminders)
  );
  const [reminder, setReminder] = useState<ReminderChoice>(initialReminder);
  const [notificationsOff, setNotificationsOff] = useState(false);

  const createEvent = useCreateEvent();
  const updateEvent = useUpdateEvent();
  const { data: membersData } = useHouseholdMembers();

  const handleSubmit = async () => {
    if (!title.trim() || !startDate) {
      if (!title.trim()) {
        setFieldErrors({ title: t("events.enterTitle", "Please enter a title") });
      }
      if (!startDate) {
        Alert.alert(t("common.error", "Error"), t("events.enterStartDate", "Please select a start date"));
      }
      return;
    }
    if (endDate && endDate < startDate) {
      Alert.alert(t("common.errorTitle", "Error"), t("events.endBeforeStart", "The end can't be before the start."));
      return;
    }

    try {
      const payload = {
        title: title.trim(),
        description: description.trim() || undefined,
        location: location.trim() || undefined,
        startDate: startDate.toISOString(),
        endDate: endDate ? endDate.toISOString() : undefined,
        allDay,
        visibility,
        attendeeIds: visibility === "custom" ? attendeeIds : undefined,
        reminderMinutes: isEditing
          ? reminder === initialReminder
            ? undefined
            : reminder === null
              ? []
              : [reminder]
          : reminder === null
            ? undefined
            : [reminder],
      };
      if (isEditing) {
        await updateEvent.mutateAsync({ id: editItem.id, ...payload });
      } else {
        await createEvent.mutateAsync(payload);
      }
      onSuccess?.();
    } catch (err: unknown) {
      Alert.alert(t("common.errorTitle", "Error"), err instanceof Error ? err.message : isEditing ? t("events.updateFailed", "Failed to update event") : t("events.createFailed", "Failed to create event"));
    }
  };

  // Ask for notification permission only when a reminder is picked.
  const chooseReminder = async (value: ReminderChoice) => {
    setReminder(value);
    if (value === null || !supportsLocalReminders) {
      setNotificationsOff(false);
      return;
    }
    const granted = await requestNotificationPermission();
    setNotificationsOff(!granted);
    if (granted) {
      // Same permission also covers household pushes; register the token now.
      registerForPushNotifications({ prompt: false }).catch(() => {});
    }
  };

  const reminderLabel = (value: ReminderChoice): string => {
    if (value === null) return t("events.reminderNone", "None");
    if (value === 0) return t("events.reminderAtStart", "At start");
    if (value === 60) return t("events.reminderOneHour", "1 hour before");
    if (value === 1440) return t("events.reminderOneDay", "1 day before");
    return t("events.reminderMinutesBefore", "{{count}} min before", { count: value });
  };

  const visibilityOptions: { value: Visibility; label: string }[] = [
    { value: "personal", label: t("events.personal") },
    { value: "household", label: t("events.household") },
    { value: "custom", label: t("events.custom") },
  ];

  return (
    <KeyboardAwareScrollView contentContainerStyle={{ padding: 16, gap: 4 }}>
      <Text accessibilityRole="header" style={{ fontSize: 20, fontWeight: "bold", color: colors.text, marginBottom: 8 }}>
        {isEditing ? t("events.editEvent", "Edit Event") : t("events.addEvent")}
      </Text>

      <Input
        label={t("common.title", "Title")}
        placeholder={t("events.titlePlaceholder", "Event name")}
        value={title}
        onChangeText={(v) => {
          setTitle(v);
          if (fieldErrors.title) setFieldErrors({});
        }}
        error={fieldErrors.title}
      />
      <Input label={t("events.locationOptional", "Location (optional)")} placeholder={t("events.locationPlaceholder", "Where?")} value={location} onChangeText={setLocation} />

      <Checkbox checked={allDay} onCheckedChange={setAllDay} label={t("events.allDay")} />

      <DatePicker
        label={t("events.startDate")}
        value={startDate}
        onChange={setStartDate}
        mode={allDay ? "date" : "datetime"}
        placeholder={t("expenses.selectDate")}
      />

      <DatePicker
        label={t("events.endDateOptional", "End Date (optional)")}
        value={endDate}
        onChange={setEndDate}
        mode={allDay ? "date" : "datetime"}
        placeholder={t("expenses.selectDate")}
        minimumDate={startDate}
        optional
        onClear={() => setEndDate(undefined)}
      />

      {/* Reminder */}
      <Text style={{ fontSize: 14, fontWeight: "500", color: colors.text, marginBottom: 6 }}>
        {t("events.reminder", "Reminder")}
      </Text>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t("events.reminder", "Reminder")}
        style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 8 }}
      >
        {reminderChoicesFor(reminder).map((value) => {
          const selected = reminder === value;
          return (
            <TouchableOpacity
              key={value ?? "none"}
              onPress={() => void chooseReminder(value)}
              accessibilityRole="radio"
              accessibilityLabel={reminderLabel(value)}
              accessibilityState={{ checked: selected }}
              style={{
                minHeight: 44,
                paddingHorizontal: 14,
                borderRadius: 8,
                backgroundColor: selected ? colors.primary : colors.muted,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text
                maxFontSizeMultiplier={CONTROL_MAX_FONT_SCALE}
                style={{
                  color: selected ? colors.primaryForeground : colors.text,
                  fontWeight: "600",
                  fontSize: 13,
                }}
              >
                {reminderLabel(value)}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {allDay && reminder !== null && (
        <Text style={{ fontSize: 13, color: colors.textSecondary, marginBottom: 8 }}>
          {t("events.reminderAllDayHint", "For all-day events, reminders count back from 9:00.")}
        </Text>
      )}
      {notificationsOff && reminder !== null && (
        <View
          accessibilityRole="alert"
          style={{
            borderRadius: 8,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.card,
            padding: 12,
            marginBottom: 12,
            gap: 4,
          }}
        >
          <Text style={{ fontSize: 14, fontWeight: "600", color: colors.text }}>
            {t("settings.notificationsOffTitle", "Notifications are off")}
          </Text>
          <Text style={{ fontSize: 13, color: colors.textSecondary }}>
            {t(
              "events.reminderNotificationsOff",
              "The reminder is saved, but this device will not alert you. To get it, allow notifications for Wohnly in Settings."
            )}
          </Text>
          <TouchableOpacity
            onPress={() => Linking.openSettings().catch(() => {})}
            accessibilityRole="button"
            style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}
          >
            <Text style={{ fontSize: 14, fontWeight: "600", color: colors.primary }}>
              {t("settings.openSystemSettings", "Open Settings")}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      <Input label={t("common.descriptionOptional", "Description (optional)")} placeholder={t("events.descriptionPlaceholder", "Details...")} value={description} onChangeText={setDescription} multiline numberOfLines={2} />

      {/* Visibility selector */}
      <Text style={{ fontSize: 14, fontWeight: "500", color: colors.text, marginBottom: 6 }}>
        {t("events.visibility")}
      </Text>
      <View style={{ flexDirection: "row", gap: 8, marginBottom: 12 }}>
        {visibilityOptions.map((opt) => (
          <TouchableOpacity
            key={opt.value}
            onPress={() => setVisibility(opt.value)}
            accessibilityRole="button"
            accessibilityLabel={opt.label}
            accessibilityState={{ selected: visibility === opt.value }}
            style={{
              flex: 1,
              paddingVertical: 10,
              borderRadius: 8,
              backgroundColor: visibility === opt.value ? colors.primary : colors.muted,
              alignItems: "center",
            }}
          >
            <Text style={{
              color: visibility === opt.value ? colors.primaryForeground : colors.text,
              fontWeight: "600",
              fontSize: 13,
            }}>
              {opt.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Member picker only for custom visibility */}
      {visibility === "custom" && membersData?.members && (
        <MemberPicker
          label={t("events.attendees")}
          members={membersData.members}
          selectedIds={attendeeIds}
          onSelectionChange={setAttendeeIds}
        />
      )}

      <View style={{ flexDirection: "row", gap: 12, marginTop: 8 }}>
        {onCancel && (
          <Button variant="ghost" onPress={onCancel} style={{ flex: 1 }}>{t("common.cancel")}</Button>
        )}
        <Button onPress={handleSubmit} loading={isEditing ? updateEvent.isPending : createEvent.isPending} disabled={!title.trim() || !startDate} style={{ flex: 2 }}>
          {isEditing ? t("common.save", "Save") : t("events.addEvent")}
        </Button>
      </View>
    </KeyboardAwareScrollView>
  );
}
