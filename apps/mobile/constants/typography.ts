/**
 * Upper limits for Dynamic Type scaling on text that is already large or sits
 * in a fixed grid. At the largest accessibility sizes, uncapped 28 to 34pt
 * titles grew past 90pt and broke single words across lines ("Welco / me"),
 * and calendar day numbers overlapped. Body text keeps scaling without limit.
 */
export const TITLE_MAX_FONT_SCALE = 1.4;
/** Names in the Lists menu: "Einkaufsliste" broke in the middle of the word above this. */
export const LIST_TITLE_MAX_FONT_SCALE = 2;
/** Buttons, segmented tabs and chips that share a row with other controls. */
export const CONTROL_MAX_FONT_SCALE = 1.6;
/** Calendar weekday letters and day numbers in a seven-column grid. */
export const GRID_MAX_FONT_SCALE = 1.2;
