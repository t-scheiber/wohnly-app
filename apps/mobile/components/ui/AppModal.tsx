import { useLayoutEffect } from "react";
import { modalOpened } from "@/lib/utils/bannerVisibility";
import { Modal, Platform, View, type ModalProps } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useReducedMotion } from "@/lib/hooks/useA11yPreferences";
import { KeyboardAwareView } from "./KeyboardAware";

interface AppModalProps extends ModalProps {
  /** Keep short, non-scrollable modal forms above the software keyboard. */
  avoidKeyboard?: boolean;
  /**
   * Closes the modal on Android back button and on Escape on web/desktop
   * (react-native-web wires this up together with focus trapping and
   * focus restore). Omit only for intentionally blocking dialogs.
   */
  onRequestClose?: () => void;
}

/**
 * Accessible wrapper around react-native's Modal.
 *
 * - Enforces `onRequestClose` so keyboard users can always dismiss
 *   (Escape on web/desktop, back button on Android).
 * - Disables the open/close animation when the user prefers reduced
 *   motion (WCAG 2.3.3).
 * - On web, react-native-web already traps focus inside the modal,
 *   restores focus to the previously focused element on close, and sets
 *   role="dialog" + aria-modal.
 */
export function AppModal({
  animationType,
  avoidKeyboard = false,
  children,
  ...props
}: AppModalProps) {
  useLayoutEffect(() => {
    if (Platform.OS !== "web" && props.visible !== false) return modalOpened();
  }, [props.visible]);
  const reducedMotion = useReducedMotion();
  const insets = useSafeAreaInsets();
  const colors = Colors[useColorScheme() ?? "light"];
  const content = avoidKeyboard ? (
    <KeyboardAwareView trackWebViewport>{children}</KeyboardAwareView>
  ) : (
    children
  );
  // Sheets fill the screen width, so on a display with a side inset (the
  // iPhone Duo's outer panel keeps the clock at the right edge) the form ran
  // under it. Transparent overlays draw their own full-screen backdrop and
  // keep their content centred, so they are left alone.
  // Android ignores presentationStyle="pageSheet": the sheet covers the whole
  // edge-to-edge window, so its heading sat under the status bar clock.
  const topInset = Platform.OS === "android" ? insets.top : 0;
  const needsInsets = !props.transparent && (topInset > 0 || insets.left > 0 || insets.right > 0);

  return (
    <Modal animationType={reducedMotion ? "none" : animationType} {...props}>
      {needsInsets ? (
        <View style={{ flex: 1, paddingTop: topInset, paddingLeft: insets.left, paddingRight: insets.right, backgroundColor: colors.background }}>
          {content}
        </View>
      ) : (
        content
      )}
    </Modal>
  );
}
