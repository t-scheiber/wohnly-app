import { StyleSheet, TextInput, View } from "react-native";
import { useRef } from "react";
import { Colors } from "@/constants/Colors";
import { useTheme } from "@/lib/hooks/useTheme";
import { useTranslation } from "react-i18next";

export function VerificationCodeInput({
  value,
  onChange,
  error,
}: {
  value: string;
  onChange: (v: string) => void;
  error?: boolean;
}) {
  const { t } = useTranslation();
  const { colorScheme } = useTheme();
  const colors = Colors[colorScheme];
  const ref = useRef<TextInput>(null);
  return (
    <View style={styles.container}>
      <TextInput
        ref={ref}
        value={value}
        onChangeText={(t) => {
          const digits = t.replace(/\D/g, "").slice(0, 6);
          onChange(digits);
          // iPadOS shows number-pad as a small floating keypad. UIKit uses
          // the next tap outside it only to close the keypad, so Approve
          // needed two taps. Closing the keypad once all six digits are in
          // makes the first tap on Approve count on every device.
          if (digits.length === 6 && value.length < 6) ref.current?.blur();
        }}
        keyboardType="number-pad"
        autoFocus
        maxLength={6}
        style={[
          styles.input,
          {
            backgroundColor: colors.card,
            color: colors.text,
            borderColor: error ? "#d32f2f" : colors.border,
          },
        ]}
        accessibilityLabel={t("access.verificationCode", "Verification code")}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: "center", marginVertical: 16 },
  input: {
    fontSize: 28,
    letterSpacing: 10,
    textAlign: "center",
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderWidth: 2,
    borderRadius: 12,
    minWidth: 240,
    fontVariant: ["tabular-nums"],
  },
});
