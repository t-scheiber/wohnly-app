import { createElement, useState } from "react";
import { View, Text, TouchableOpacity, Platform, Modal, Pressable } from "react-native";
import DateTimePicker, { type DateTimePickerEvent } from "@react-native-community/datetimepicker";
import { Colors } from "@/constants/Colors";
import { formatLongDate, formatLongDateTime, fromInputValue, toInputValue } from "@/lib/format/date";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useReducedMotion } from "@/lib/hooks/useA11yPreferences";
import { useTimeFormat } from "@/lib/hooks/useTimeFormat";
import { useTranslation } from "react-i18next";

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

interface DatePickerProps {
  value?: Date;
  onChange: (date: Date) => void;
  mode?: "date" | "datetime";
  label?: string;
  placeholder?: string;
  minimumDate?: Date;
  maximumDate?: Date;
  optional?: boolean;
  onClear?: () => void;
}

export function DatePicker({
  value,
  onChange,
  mode = "date",
  label,
  placeholder,
  minimumDate,
  maximumDate,
  optional,
  onClear,
}: DatePickerProps) {
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const { t, i18n } = useTranslation();
  const reducedMotion = useReducedMotion();
  const timeFormat = useTimeFormat();

  const [show, setShow] = useState(false);
  // What the iPhone wheel shows before a date is set. "Done" picks it as is.
  const [wheelStart, setWheelStart] = useState(() => new Date());
  // Android has no combined picker, so the date comes first, then the time.
  const [androidDate, setAndroidDate] = useState<Date | null>(null);
  // What is typed on web right now, while it isn't a complete date yet.
  const [draft, setDraft] = useState<string | null>(null);

  const handleAndroidChange = (event: DateTimePickerEvent, selected?: Date) => {
    const pickingTime = androidDate !== null;
    if (event.type !== "set" || !selected) {
      setShow(false);
      setAndroidDate(null);
      return;
    }
    if (mode === "datetime" && !pickingTime) {
      setAndroidDate(selected);
      return;
    }
    setShow(false);
    setAndroidDate(null);
    onChange(selected);
  };

  const open = () => {
    let start = new Date();
    if (minimumDate && start < minimumDate) start = minimumDate;
    if (maximumDate && start > maximumDate) start = maximumDate;
    setWheelStart(start);
    setShow(true);
  };

  const formatValue = () => {
    if (!value) return placeholder ?? t("common.selectDate", "Select date");
    return mode === "datetime"
      ? formatLongDateTime(value, i18n.language, timeFormat)
      : formatLongDate(value, i18n.language);
  };

  const webInput = () =>
    createElement("input", {
      type: mode === "datetime" ? "datetime-local" : "date",
      value: draft ?? toInputValue(value, mode === "datetime"),
      min: minimumDate && toInputValue(minimumDate, mode === "datetime"),
      max: maximumDate && toInputValue(maximumDate, mode === "datetime"),
      "aria-label": label ?? t("common.selectDate", "Select date"),
      onChange: (event: { target: { value: string } }) => {
        const text = event.target.value;
        const date = fromInputValue(text, value ?? new Date());
        const inRange = date && !(minimumDate && date < startOfDay(minimumDate)) && !(maximumDate && startOfDay(date) > maximumDate);
        setDraft(inRange ? null : text);
        if (inRange) onChange(date);
      },
      onBlur: () => setDraft(null),
      style: {
        flex: 1,
        minWidth: 0,
        minHeight: 44,
        padding: 12,
        border: "none",
        background: "transparent",
        color: value ? colors.text : colors.textSecondary,
        colorScheme,
        font: "inherit",
        fontFamily: "system-ui, sans-serif",
        fontSize: 16,
      },
    });

  return (
    <View style={{ marginBottom: 12 }}>
      {label && (
        <Text
          accessibilityElementsHidden
          importantForAccessibility="no"
          style={{ fontSize: 14, fontWeight: "500", color: colors.text, marginBottom: 6 }}
        >
          {label}
        </Text>
      )}
      <View
        style={{
          backgroundColor: colors.card,
          borderWidth: 1,
          borderColor: colors.inputBorder,
          borderRadius: 10,
          flexDirection: "row",
          alignItems: "center",
        }}
      >
        {Platform.OS === "web" ? webInput() : <TouchableOpacity
          onPress={open}
          accessibilityRole="button"
          accessibilityLabel={label ?? t("common.selectDate", "Select date")}
          accessibilityValue={value ? { text: formatValue() } : undefined}
          accessibilityHint={t("common.selectDateHint", "Opens a date picker")}
          style={{
            flex: 1,
            padding: 14,
            minHeight: 44,
            justifyContent: "center",
          }}
        >
          <Text style={{ fontSize: 16, color: value ? colors.text : colors.textSecondary }}>
            {formatValue()}
          </Text>
        </TouchableOpacity>}
        {optional && value && onClear && (
          <TouchableOpacity
            onPress={onClear}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={t("common.clearDate", "Clear date")}
            style={{ paddingHorizontal: 14, minHeight: 44, justifyContent: "center" }}
          >
            <Text style={{ fontSize: 14, color: colors.textSecondary }}>
              {t("common.clear", "Clear")}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {show && Platform.OS === "android" && (
        <DateTimePicker
          key={androidDate ? "time" : "date"}
          value={androidDate ?? value ?? new Date()}
          mode={androidDate ? "time" : "date"}
          is24Hour={timeFormat === "24h"}
          display="default"
          onChange={handleAndroidChange}
          minimumDate={androidDate ? undefined : minimumDate}
          maximumDate={androidDate ? undefined : maximumDate}
          themeVariant={colorScheme}
        />
      )}

      {show && Platform.OS === "ios" && (
        <Modal
          transparent
          animationType={reducedMotion ? "none" : "fade"}
          onRequestClose={() => setShow(false)}
        >
          <Pressable
            onPress={() => setShow(false)}
            // One accessible element would swallow the wheel and "Done" for VoiceOver.
            accessible={false}
            onAccessibilityEscape={() => setShow(false)}
            style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "flex-end" }}
          >
            <Pressable
              onPress={() => {}}
              accessible={false}
              accessibilityViewIsModal
              style={{
                backgroundColor: colors.card,
                borderTopLeftRadius: 20,
                borderTopRightRadius: 20,
                paddingBottom: 40,
              }}
            >
              <View style={{ flexDirection: "row", justifyContent: "flex-end", padding: 16 }}>
                <TouchableOpacity
                  onPress={() => {
                    if (!value) onChange(wheelStart);
                    setShow(false);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={t("common.done", "Done")}
                  style={{ minHeight: 44, minWidth: 44, justifyContent: "center", alignItems: "center" }}
                >
                  <Text style={{ fontSize: 16, fontWeight: "600", color: colors.primary }}>
                    {t("common.done", "Done")}
                  </Text>
                </TouchableOpacity>
              </View>
              <DateTimePicker
                value={value ?? wheelStart}
                mode={mode}
                display="spinner"
                onChange={(_event, selected) => {
                  if (selected) onChange(selected);
                }}
                minimumDate={minimumDate}
                maximumDate={maximumDate}
                themeVariant={colorScheme}
                style={{ height: 200, alignSelf: "center" }}
              />
            </Pressable>
          </Pressable>
        </Modal>
      )}
    </View>
  );
}
