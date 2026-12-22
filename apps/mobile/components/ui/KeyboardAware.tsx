import { useEffect, useRef, useState } from "react";
import {
  Dimensions,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  type KeyboardAvoidingViewProps,
  type LayoutChangeEvent,
  type ScrollViewProps,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type KeyboardAwareViewProps = KeyboardAvoidingViewProps & {
  keyboardVerticalOffset?: number;
  /** Needed for web Modal portals; normal routed screens inherit root sizing. */
  trackWebViewport?: boolean;
};

/**
 * Cross-platform keyboard-safe container.
 *
 * Native uses KeyboardAvoidingView. Mobile web follows visualViewport as the
 * software keyboard opens, which also works when the content lives in a Modal
 * portal outside the app's normal root view.
 */
export function KeyboardAwareView({
  children,
  style,
  keyboardVerticalOffset,
  trackWebViewport = false,
  onLayout,
  ...props
}: KeyboardAwareViewProps) {
  const [webViewportHeight, setWebViewportHeight] = useState<number>();
  // KeyboardAvoidingView compares its parent-relative frame with the
  // keyboard's screen position. Under a navigation header (or inside a page
  // sheet) that frame starts lower on screen than it thinks, so it pushed the
  // todo and shopping inputs up too little and left them under the keyboard.
  // Measure how far the parent sits from the top of the window and use that
  // as the offset, unless the caller passes one.
  const [windowOffset, setWindowOffset] = useState(0);
  const autoOffset = Platform.OS !== "web" && keyboardVerticalOffset === undefined;
  const layoutY = useRef(0);
  const probe = useRef<View>(null);
  const measureNow = () => {
    probe.current?.measureInWindow((_x, y) => {
      const next = Math.max(0, Math.round(y - layoutY.current));
      // A sheet that is still sliding in reports a position far down the
      // screen. Ignore those readings; the delayed measure below catches the
      // settled position.
      if (next > Dimensions.get("window").height / 2) return;
      setWindowOffset((prev) => (prev === next ? prev : next));
    });
  };
  const measure = () => {
    if (!autoOffset) return;
    measureNow();
    setTimeout(measureNow, 450);
  };
  const handleLayout = (event: LayoutChangeEvent) => {
    layoutY.current = event.nativeEvent.layout.y;
    onLayout?.(event);
    measure();
  };

  useEffect(() => {
    if (Platform.OS !== "web" || !trackWebViewport) return;
    const viewport = window.visualViewport;
    const update = () =>
      setWebViewportHeight(Math.round(viewport?.height ?? window.innerHeight));
    update();
    viewport?.addEventListener("resize", update);
    window.addEventListener("resize", update);
    return () => {
      viewport?.removeEventListener("resize", update);
      window.removeEventListener("resize", update);
    };
  }, [trackWebViewport]);

  return (
    <KeyboardAvoidingView
      {...props}
      // Android draws edge to edge, so the window no longer shrinks for the keyboard.
      behavior={Platform.OS === "web" ? undefined : "padding"}
      keyboardVerticalOffset={keyboardVerticalOffset ?? windowOffset}
      onLayout={handleLayout}
      style={[
        { flex: 1, minHeight: 0 },
        webViewportHeight
          ? { height: webViewportHeight, maxHeight: webViewportHeight }
          : null,
        style,
      ]}
    >
      {autoOffset && (
        <View
          ref={probe}
          onLayout={measure}
          pointerEvents="none"
          style={{ position: "absolute", top: 0, left: 0, width: 0, height: 0 }}
        />
      )}
      {children}
    </KeyboardAvoidingView>
  );
}

type KeyboardAwareScrollViewProps = ScrollViewProps & {
  keyboardVerticalOffset?: number;
  trackWebViewport?: boolean;
  /**
   * iOS only. "insets" (default) lets UIKit inset the content, which works in
   * form sheets that move with the keyboard. "resize" shrinks the view to the
   * space above the keyboard, so a short, vertically centered full-screen form
   * keeps its submit button in view instead of under the keyboard.
   */
  iosKeyboardMode?: "insets" | "resize";
};

/** Scrollable form whose focused fields and trailing actions remain reachable. */
export function KeyboardAwareScrollView({
  contentContainerStyle,
  keyboardDismissMode,
  keyboardShouldPersistTaps,
  keyboardVerticalOffset,
  trackWebViewport = true,
  iosKeyboardMode = "insets",
  style,
  ...props
}: KeyboardAwareScrollViewProps) {
  const insets = useSafeAreaInsets();
  const flattenedContentStyle = StyleSheet.flatten(contentContainerStyle);
  const existingBottomPadding =
    typeof flattenedContentStyle?.paddingBottom === "number"
      ? flattenedContentStyle.paddingBottom
      : 0;

  if (Platform.OS === "ios" && iosKeyboardMode === "insets") {
    return (
      <ScrollView
        {...props}
        // UIKit insets the content by the keyboard overlap in window
        // coordinates and scrolls the focused field into view. Padding from
        // KeyboardAvoidingView did neither inside iPad form sheets, so the
        // lower fields of a form stayed under the keyboard.
        automaticallyAdjustKeyboardInsets
        style={[{ flex: 1 }, style]}
        contentContainerStyle={[
          contentContainerStyle,
          {
            paddingBottom: Math.max(
              existingBottomPadding,
              insets.bottom + 24,
            ),
          },
        ]}
        keyboardShouldPersistTaps={keyboardShouldPersistTaps ?? "handled"}
        keyboardDismissMode={
          keyboardDismissMode ?? "interactive"
        }
      />
    );
  }

  return (
    <KeyboardAwareView
      keyboardVerticalOffset={keyboardVerticalOffset}
      trackWebViewport={trackWebViewport}
    >
      <ScrollView
        {...props}
        style={[{ flex: 1 }, style]}
        contentContainerStyle={[
          contentContainerStyle,
          {
            paddingBottom: Math.max(
              existingBottomPadding,
              insets.bottom + 24,
            ),
          },
        ]}
        keyboardShouldPersistTaps={keyboardShouldPersistTaps ?? "handled"}
        keyboardDismissMode={
          keyboardDismissMode ?? (Platform.OS === "ios" ? "interactive" : "on-drag")
        }
      />
    </KeyboardAwareView>
  );
}
