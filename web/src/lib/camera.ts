import { isNarrowWidth } from './viewport';

export const SELECT_MIN_ZOOM = 16.5;
export const SELECT_DURATION_MS = 500;
/** Width of the building panel on wide screens. */
export const PANEL_WIDTH_PX = 360;
/** Share of the screen height the building sheet takes on narrow screens. */
export const SHEET_HEIGHT_FRACTION = 0.45;

type Input = {
  center: [number, number];
  /** Current zoom of the map. */
  zoom: number;
  /** Window size in CSS pixels. */
  width: number;
  height: number;
};

/**
 * easeTo options that bring a selected building into view without letting it hide under the
 * building panel (right side on wide screens, bottom sheet on narrow ones). Never zooms out.
 */
export function selectionCamera({ center, zoom, width, height }: Input) {
  return {
    center,
    zoom: Math.max(zoom, SELECT_MIN_ZOOM),
    duration: SELECT_DURATION_MS,
    padding: isNarrowWidth(width)
      ? { bottom: Math.round(height * SHEET_HEIGHT_FRACTION) }
      : { right: PANEL_WIDTH_PX },
  };
}
