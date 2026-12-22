import { useState } from "react";
import { View, Text, TouchableOpacity, Platform } from "react-native";
import { Alert } from "@/lib/utils/alert";
import { Button } from "../ui/Button";
import { DatePicker } from "../ui/DatePicker";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTranslation } from "react-i18next";
import { apiText } from "@/lib/api/client";
import { useExpenses } from "@/lib/api/queries";
import { useExpenseCredits } from "@/lib/api/queries-finance";
import { fillEncryptedTitles } from "@/lib/utils/csvTitles";
import { Download } from "lucide-react-native";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";

interface ExportSheetProps {
  onClose: () => void;
}

export function ExportSheet({ onClose }: ExportSheetProps) {
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const { t } = useTranslation();

  const [fromDate, setFromDate] = useState<Date | null>(null);
  const [toDate, setToDate] = useState<Date | null>(null);
  // Default range endpoints, computed once so render stays pure
  const [defaultFromDate] = useState(
    () => new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
  );
  const [defaultToDate] = useState(() => new Date());
  const [useRange, setUseRange] = useState(false);
  const [loading, setLoading] = useState(false);
  // Titles decrypted on this device, for rows the server can only mark
  // "[encrypted]" in the export.
  const expenses = useExpenses();
  const credits = useExpenseCredits();

  const handleExport = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ format: "csv", ids: "1" });
      if (useRange) {
        // Use what the date pickers show, even if the user never changed them,
        // and include the whole first and last day
        const from = new Date(fromDate ?? defaultFromDate);
        from.setHours(0, 0, 0, 0);
        const to = new Date(toDate ?? defaultToDate);
        to.setHours(23, 59, 59, 999);
        params.set("from", from.toISOString());
        params.set("to", to.toISOString());
      }

      // The export endpoint returns text/csv, so read it as text, not JSON
      const raw = await apiText(`/api/expenses/export?${params}`);
      const list = expenses.data?.expenses ?? (await expenses.refetch()).data?.expenses ?? [];
      // Refunds and deposits are rows of their own, with their own titles.
      const creditList = credits.data?.credits ?? (await credits.refetch()).data?.credits ?? [];
      const csv = fillEncryptedTitles(
        raw,
        new Map([...list, ...creditList].map((e) => [e.id, e.title] as [string, string])),
      );
      const filename = `wohnly-expenses-${new Date().toISOString().split("T")[0]}.csv`;

      if (Platform.OS === "web") {
        // Web: trigger a browser download
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
      } else {
        // Native: write to the cache folder and open the share sheet
        const file = new File(Paths.cache, filename);
        file.create({ overwrite: true });
        file.write(csv);

        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(file.uri, {
            mimeType: "text/csv",
            UTI: "public.comma-separated-values-text",
            dialogTitle: t("expenses.exportExpenses", "Export Expenses"),
          });
        }
      }

      onClose();
    } catch (err) {
      Alert.alert(t("common.errorTitle", "Error"), err instanceof Error ? err.message : t("expenses.exportFailed", "Export failed"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={{ padding: 24, gap: 16 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 4 }}>
        <Download size={22} color={colors.primary} />
        <Text style={{ fontSize: 20, fontWeight: "bold", color: colors.text }}>
          {t("expenses.exportExpenses", "Export Expenses")}
        </Text>
      </View>

      {/* Date range toggle */}
      <View>
        <Text style={{ fontSize: 14, fontWeight: "500", color: colors.text, marginBottom: 8 }}>
          {t("expenses.exportDateRange", "Date Range")}
        </Text>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <TouchableOpacity
            onPress={() => setUseRange(false)}
            accessibilityRole="button"
            accessibilityLabel={t("expenses.exportAll", "All Time")}
            accessibilityState={{ selected: !useRange }}
            style={{
              flex: 1,
              paddingVertical: 10,
              borderRadius: 8,
              backgroundColor: !useRange ? colors.primary : colors.muted,
              alignItems: "center",
            }}
          >
            <Text style={{ color: !useRange ? colors.primaryForeground : colors.text, fontWeight: "600" }}>
              {t("expenses.exportAll", "All Time")}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setUseRange(true)}
            accessibilityRole="button"
            accessibilityLabel={t("expenses.exportCustomRange", "Custom")}
            accessibilityState={{ selected: useRange }}
            style={{
              flex: 1,
              paddingVertical: 10,
              borderRadius: 8,
              backgroundColor: useRange ? colors.primary : colors.muted,
              alignItems: "center",
            }}
          >
            <Text style={{ color: useRange ? colors.primaryForeground : colors.text, fontWeight: "600" }}>
              {t("expenses.exportCustomRange", "Custom")}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {useRange && (
        <View style={{ gap: 12 }}>
          <DatePicker
            label={t("expenses.exportFrom", "From")}
            value={fromDate ?? defaultFromDate}
            onChange={setFromDate}
            mode="date"
          />
          <DatePicker
            label={t("expenses.exportTo", "To")}
            value={toDate ?? defaultToDate}
            onChange={setToDate}
            mode="date"
          />
        </View>
      )}

      <View style={{ flexDirection: "row", gap: 12, marginTop: 8 }}>
        <Button variant="ghost" onPress={onClose} style={{ flex: 1 }}>
          {t("common.cancel")}
        </Button>
        <Button onPress={handleExport} loading={loading} style={{ flex: 2 }}>
          {t("expenses.exportCsv", "Export CSV")}
        </Button>
      </View>
    </View>
  );
}
