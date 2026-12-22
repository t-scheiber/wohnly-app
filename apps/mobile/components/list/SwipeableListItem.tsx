/**
 * Shared swipeable list item with delete action.
 * Mobile: swipe right-to-left reveals red delete button.
 * Web: no swipe, delete handled by select mode.
 */
import { useRef } from "react";
import {
  Text,
  TouchableOpacity,
  Platform,
  StyleSheet,
  View,
  type AccessibilityActionEvent,
  type AccessibilityActionInfo,
} from "react-native";
import { Trash2 } from "lucide-react-native";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { Colors } from "@/constants/Colors";
import { confirmAction } from "@/lib/utils/confirm";
import { notifyWarning } from "@/lib/utils/haptics";
import { useTranslation } from "react-i18next";

// Only import Swipeable on native
let Swipeable: typeof import("react-native-gesture-handler/ReanimatedSwipeable").default | null = null;
if (Platform.OS !== "web") {
  try {
    Swipeable = require("react-native-gesture-handler/ReanimatedSwipeable").default;
  } catch {}
}

/** Spread onto the element that screen readers focus inside the row. */
export interface RowAccessibility {
  accessibilityActions?: AccessibilityActionInfo[];
  onAccessibilityAction?: (event: AccessibilityActionEvent) => void;
}

interface Props {
  /**
   * Rows with their own controls pass a function and spread its argument onto
   * the main control. The wrapper then stays invisible to screen readers. As
   * one accessible element it would hide those controls from VoiceOver.
   */
  children: React.ReactNode | ((row: RowAccessibility) => React.ReactNode);
  onDelete: () => void;
  onPress?: () => void;
  /** Offers "Edit" as a screen reader action, for rows that open on a long press. */
  onEdit?: () => void;
  deleteConfirmTitle?: string;
  deleteConfirmMessage?: string;
  enabled?: boolean;
}

function RowContent({ render, row }: { render: (row: RowAccessibility) => React.ReactNode; row: RowAccessibility }) {
  return <>{render(row)}</>;
}

export default function SwipeableListItem({
  children,
  onDelete,
  onPress,
  onEdit,
  deleteConfirmTitle: deleteConfirmTitleProp,
  deleteConfirmMessage: deleteConfirmMessageProp,
  enabled = true,
}: Props) {
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const { t } = useTranslation();
  const deleteConfirmTitle = deleteConfirmTitleProp ?? t("common.delete");
  const deleteConfirmMessage = deleteConfirmMessageProp ?? t("lists.deleteItemConfirm", "Are you sure you want to delete this item?");
  const swipeableRef = useRef<any>(null);

  const handleDelete = () => {
    notifyWarning();
    confirmAction(deleteConfirmTitle, deleteConfirmMessage, () => {
      onDelete();
    });
    swipeableRef.current?.close();
  };

  const renderRightActions = () => (
    <TouchableOpacity
      onPress={handleDelete}
      // It sits behind every closed row, so screen readers would read it out
      // before each one. They delete through the row's own action instead.
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.deleteAction}
      activeOpacity={0.8}
    >
      <Trash2 size={20} color="#fff" />
      <Text style={styles.deleteText}>{t("common.delete")}</Text>
    </TouchableOpacity>
  );

  const rowAccessibility: RowAccessibility =
    Platform.OS !== "web" && enabled
      ? {
          accessibilityActions: [
            ...(onEdit ? [{ name: "edit", label: t("common.edit") }] : []),
            { name: "delete", label: deleteConfirmTitle },
          ],
          onAccessibilityAction: (event) => {
            if (event.nativeEvent.actionName === "delete") handleDelete();
            if (event.nativeEvent.actionName === "edit") onEdit?.();
          },
        }
      : {};

  // A touchable without onPress is announced as disabled in browsers, together
  // with every button inside it.
  if (Platform.OS === "web" && !onPress) {
    return <View>{typeof children === "function" ? <RowContent render={children} row={rowAccessibility} /> : children}</View>;
  }

  const content =
    typeof children === "function" ? (
      <TouchableOpacity
        onPress={onPress}
        activeOpacity={0.7}
        disabled={!onPress}
        accessible={false}
        focusable={false}
        importantForAccessibility="no"
      >
        <RowContent render={children} row={rowAccessibility} />
      </TouchableOpacity>
    ) : (
      <TouchableOpacity
        onPress={onPress}
        activeOpacity={0.7}
        disabled={!onPress}
        accessibilityRole={onPress ? "button" : undefined}
        {...rowAccessibility}
      >
        {children}
      </TouchableOpacity>
    );

  // Web: no swipe, just render content
  if (Platform.OS === "web" || !Swipeable || !enabled) {
    return content;
  }

  return (
    <Swipeable
      ref={swipeableRef}
      renderRightActions={renderRightActions}
      overshootRight={false}
      // Rows keep their spacing as a bottom margin inside the swipeable. An
      // opaque row container stops the red delete action from showing
      // through that gap while the row is closed.
      childrenContainerStyle={{ backgroundColor: colors.background }}
    >
      {content}
    </Swipeable>
  );
}

const styles = StyleSheet.create({
  deleteAction: {
    backgroundColor: "#dc2626",
    justifyContent: "center",
    alignItems: "center",
    width: 80,
    flexDirection: "column",
    gap: 4,
    borderRadius: 12,
    marginLeft: 8,
  },
  deleteText: {
    color: "#fff",
    fontSize: 12,
    fontWeight: "600",
  },
});
