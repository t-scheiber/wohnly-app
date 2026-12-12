import { View, Text, TextInput, TouchableOpacity } from "react-native";
import { useTranslation } from "react-i18next";
import { Checkbox } from "../ui/Checkbox";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { CONTROL_MAX_FONT_SCALE } from "@/constants/typography";
import { formatCurrency } from "@/lib/format/currency";
import { formatPercent } from "@/lib/utils/percentageSplit";
import {
  checkBillSplit,
  initialBillSplit,
  parseCents,
  parseShares,
  type BillSplitMode,
  type BillSplitState,
} from "@/lib/utils/savedSplit";

export interface SplitEditorMember {
  id: string;
  name: string;
}

interface SplitEditorProps {
  members: SplitEditorMember[];
  totalCents: number;
  currency: string;
  state: BillSplitState;
  onChange: (state: BillSplitState) => void;
  /** Shown under the rows after a failed save. */
  error?: string;
}

const MODES: BillSplitMode[] = ["equal", "percentage", "shares", "fixed"];

/** Text for a failed split check, shared by every form that uses the editor. */
export function splitErrorMessage(
  t: (key: string, options?: Record<string, unknown>) => string,
  check: ReturnType<typeof checkBillSplit>,
  currency: string,
): string | undefined {
  if (check.ok) return undefined;
  switch (check.reason) {
    case "nobody":
      return t("financeSplit.errorNobody", { defaultValue: "Choose at least one person." });
    case "invalid":
      return t("financeSplit.errorInvalid", { defaultValue: "Check the numbers. Use at most two decimals." });
    case "percentTotal":
      return t("expenses.percentMustTotal100", {
        defaultValue: "Percentages must add up to 100%. Right now they add up to {{total}}%.",
        total: formatPercent(check.totalHundredths),
      });
    case "fixedTotal":
      return check.differenceCents > 0
        ? t("financeSplit.errorFixedLeft", { defaultValue: "{{amount}} still needs a person.", amount: formatCurrency(check.differenceCents / 100, currency) })
        : t("financeSplit.errorFixedOver", { defaultValue: "The amounts are {{amount}} more than the total.", amount: formatCurrency(-check.differenceCents / 100, currency) });
  }
}

/**
 * Who pays a recurring bill and how much. Equal, percentage, shares or fixed
 * amounts, with a live preview of each person's part in the bill's currency.
 */
export function SplitEditor({ members, totalCents, currency, state, onChange, error }: SplitEditorProps) {
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const { t } = useTranslation();
  const check = checkBillSplit(state, totalCents);
  const nameOf = (id: string) => members.find((m) => m.id === id)?.name ?? t("common.member", "Member");

  const modeLabel: Record<BillSplitMode, string> = {
    equal: t("expenses.equal", "Equal"),
    percentage: t("expenses.percentage", "Percentage"),
    shares: t("expenses.shares", "Shares"),
    fixed: t("financeSplit.fixed", "Fixed"),
  };

  const switchMode = (mode: BillSplitMode) => {
    if (mode === state.mode) return;
    const included = state.rows.filter((r) => r.included).map((r) => r.memberId);
    const ids = included.length ? included : members.map((m) => m.id);
    const base = initialBillSplit(mode, ids, totalCents);
    onChange({
      mode,
      rows: members.map((m) => base.rows.find((r) => r.memberId === m.id) ?? { memberId: m.id, included: false, input: mode === "shares" ? "0" : "" }),
    });
  };

  const setRow = (memberId: string, patch: Partial<{ included: boolean; input: string }>) =>
    onChange({ ...state, rows: state.rows.map((r) => (r.memberId === memberId ? { ...r, ...patch } : r)) });

  const fillRest = (memberId: string) => {
    const others = state.rows.filter((r) => r.memberId !== memberId).reduce((s, r) => s + (parseCents(r.input) ?? 0), 0);
    const rest = totalCents - others;
    if (rest >= 0) setRow(memberId, { input: (rest / 100).toFixed(2), included: true });
  };

  const status = (() => {
    if (state.mode === "percentage") {
      const total = state.rows.reduce((s, r) => s + (Number(r.input.replace(",", ".")) || 0), 0);
      return { text: t("expenses.percentTotal", { defaultValue: "Total {{total}}%", total: formatPercent(Math.round(total * 100)) }), ok: check.ok };
    }
    if (state.mode === "fixed") {
      if (check.ok) return { text: t("expenses.balanced", "Balanced"), ok: true };
      const diff = !check.ok ? check.differenceCents : 0;
      return diff >= 0
        ? { text: t("expenses.remaining", { defaultValue: "{{amount}} left", amount: formatCurrency(diff / 100, currency) }), ok: false }
        : { text: t("expenses.overBudget", { defaultValue: "{{amount}} over", amount: formatCurrency(-diff / 100, currency) }), ok: false };
    }
    return null;
  })();

  const inputStyle = {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: error ? colors.destructive : colors.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    minHeight: 44,
    fontSize: 16,
    fontWeight: "600" as const,
    color: colors.text,
    textAlign: "right" as const,
  };

  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={{ fontSize: 14, fontWeight: "500", color: colors.text, marginBottom: 6 }}>
        {t("financeSplit.whoPays", "Who pays")}
      </Text>
      <View style={{ flexDirection: "row", gap: 6, marginBottom: 8 }} accessibilityRole="radiogroup">
        {MODES.map((mode) => (
          <TouchableOpacity
            key={mode}
            onPress={() => switchMode(mode)}
            accessibilityRole="radio"
            accessibilityState={{ selected: state.mode === mode, checked: state.mode === mode }}
            style={{
              flex: 1,
              minHeight: 44,
              paddingHorizontal: 4,
              borderRadius: 8,
              backgroundColor: state.mode === mode ? colors.primary : colors.muted,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              maxFontSizeMultiplier={CONTROL_MAX_FONT_SCALE}
              style={{ color: state.mode === mode ? colors.primaryForeground : colors.text, fontWeight: "600", fontSize: 12 }}
            >
              {modeLabel[mode]}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={{ backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: error ? colors.destructive : colors.border, padding: 14 }}>
        {status && (
          <Text
            accessibilityLiveRegion="polite"
            style={{ fontSize: 14, fontWeight: "600", color: status.ok ? colors.success : colors.warning, textAlign: "right", marginBottom: 8 }}
          >
            {status.text}
          </Text>
        )}
        {state.rows.map((row) => {
          const name = nameOf(row.memberId);
          const cents = check.preview.get(row.memberId) ?? 0;
          return (
            <View key={row.memberId} style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10, marginBottom: 8, minHeight: 44 }}>
              {state.mode === "equal" ? (
                <View style={{ flex: 1, minWidth: 96 }}>
                  <Checkbox checked={row.included} onCheckedChange={(included) => setRow(row.memberId, { included })} label={name} />
                </View>
              ) : (
                <Text style={{ flex: 1, minWidth: 96, fontSize: 15, color: colors.text }} numberOfLines={1}>{name}</Text>
              )}

              {state.mode === "percentage" && (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <TextInput
                    value={row.input}
                    onChangeText={(input) => setRow(row.memberId, { input })}
                    keyboardType="decimal-pad"
                    placeholder="0"
                    placeholderTextColor={colors.textSecondary}
                    accessibilityLabel={t("expenses.percentFor", { defaultValue: "Percentage for {{name}}", name })}
                    style={{ ...inputStyle, width: 72 }}
                  />
                  <Text style={{ fontSize: 15, fontWeight: "600", color: colors.textSecondary }}>%</Text>
                </View>
              )}

              {state.mode === "shares" && (() => {
                const current = parseShares(row.input) ?? 0;
                const step = (next: number) => setRow(row.memberId, { input: String(next), included: next > 0 });
                const stepStyle = { width: 44, height: 44, borderRadius: 8, backgroundColor: colors.muted, alignItems: "center" as const, justifyContent: "center" as const };
                return (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <TouchableOpacity
                      onPress={() => step(Math.max(0, Math.ceil(current) - 1))}
                      accessibilityRole="button"
                      accessibilityLabel={t("expenses.decreaseSharesFor", { defaultValue: "Decrease shares for {{name}}", name })}
                      style={stepStyle}
                    >
                      <Text style={{ fontSize: 18, fontWeight: "700", color: colors.text }}>-</Text>
                    </TouchableOpacity>
                    <Text style={{ fontSize: 18, fontWeight: "700", color: colors.text, minWidth: 24, textAlign: "center" }}>{row.input || "0"}</Text>
                    <TouchableOpacity
                      onPress={() => step(Math.floor(current) + 1)}
                      accessibilityRole="button"
                      accessibilityLabel={t("expenses.increaseSharesFor", { defaultValue: "Increase shares for {{name}}", name })}
                      style={stepStyle}
                    >
                      <Text style={{ fontSize: 18, fontWeight: "700", color: colors.text }}>+</Text>
                    </TouchableOpacity>
                  </View>
                );
              })()}

              {state.mode === "fixed" && (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <TextInput
                    value={row.input}
                    onChangeText={(input) => setRow(row.memberId, { input })}
                    keyboardType="decimal-pad"
                    placeholder="0.00"
                    placeholderTextColor={colors.textSecondary}
                    accessibilityLabel={t("expenses.amountFor", { defaultValue: "Amount for {{name}}", name })}
                    style={{ ...inputStyle, width: 90 }}
                  />
                  <TouchableOpacity
                    onPress={() => fillRest(row.memberId)}
                    accessibilityRole="button"
                    accessibilityLabel={t("expenses.fillRemainingFor", { defaultValue: "Fill remaining amount for {{name}}", name })}
                    style={{ backgroundColor: colors.muted, borderRadius: 6, paddingHorizontal: 8, minHeight: 44, minWidth: 44, alignItems: "center", justifyContent: "center" }}
                  >
                    <Text style={{ fontSize: 12, color: colors.primary, fontWeight: "700" }}>{t("expenses.fillRest", "Rest")}</Text>
                  </TouchableOpacity>
                </View>
              )}

              {state.mode !== "fixed" && (
                <Text style={{ fontSize: 13, color: colors.textSecondary, minWidth: 72, textAlign: "right" }}>
                  {formatCurrency(cents / 100, currency)}
                </Text>
              )}
            </View>
          );
        })}
        {error && (
          <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ fontSize: 13, color: colors.destructive, marginTop: 2 }}>
            {error}
          </Text>
        )}
      </View>
    </View>
  );
}
