/** Widest the main content column grows before it is centered. */
export const CONTENT_MAX_WIDTH = 820;

/**
 * Horizontal inset that centers a CONTENT_MAX_WIDTH column in a window of
 * `width` points. Windows up to 80pt wider than the column stay full width,
 * so iPad portrait and iPad mini keep edge-to-edge lists.
 */
export function getContentSideInset(width: number): number {
  return width > CONTENT_MAX_WIDTH + 80 ? Math.floor((width - CONTENT_MAX_WIDTH) / 2) : 0;
}
