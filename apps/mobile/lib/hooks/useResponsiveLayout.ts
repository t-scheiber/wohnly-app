import { useWindowDimensions } from "react-native";
import { CONTENT_MAX_WIDTH, getContentSideInset } from "../utils/layout";

export { CONTENT_MAX_WIDTH, getContentSideInset };

/**
 * Shared phone-size bounds for responsive screen composition.
 *
 * iPhone SE (3rd gen): 375 x 667 layout points.
 * iPhone 17 Pro Max: approximately 440 x 956 layout points.
 */
export function useResponsiveLayout() {
  const { width, height } = useWindowDimensions();
  const isSmallPhone = width <= 375 || height <= 700;
  const isNarrowPhone = width < 430;
  const isLargePhone = width >= 430 && height >= 850;
  // Current iPad mini is 744 layout points wide in portrait (1488px @2x).
  const isTabletOrWider = width >= 744;
  // Wide windows (iPad landscape, 13" iPads, iPhone Duo inner display in
  // landscape, Stage Manager) center the app's content column so rows and
  // forms keep a readable length instead of stretching edge to edge.
  const contentSideInset = getContentSideInset(width);

  return {
    width,
    height,
    isSmallPhone,
    isNarrowPhone,
    isLargePhone,
    isTabletOrWider,
    screenPadding: isSmallPhone ? 12 : 16,
    titleFontSize: isSmallPhone ? 24 : 28,
    cardPadding: isSmallPhone ? 14 : 16,
    contentMaxWidth: CONTENT_MAX_WIDTH,
    contentSideInset,
  };
}
