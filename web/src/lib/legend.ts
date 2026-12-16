import { CHANGE_COLORS, UNCHANGED_OPACITY } from './mapStyle';

/** `opacity` is how strongly the swatch is drawn, matching what the map does with that color. */
export type LegendRow = { color: string; label: string; opacity: number };

/** What each building color means, in the order the legend shows them. */
export const LEGEND_ROWS: readonly LegendRow[] = [
  { color: CHANGE_COLORS.arrivals, label: 'Business registered here', opacity: 1 },
  { color: CHANGE_COLORS.departures, label: 'Business closed here', opacity: 1 },
  { color: CHANGE_COLORS.both, label: 'Both registered and closed', opacity: 1 },
  { color: CHANGE_COLORS.none, label: 'No change', opacity: UNCHANGED_OPACITY },
];

export const legendHeading = (year: number): string => `Changes in ${year}`;

/** The muted note about coverage; `area` is the bundle's `meta.area`: `san-francisco` for the whole city, or an area such as `mission`. */
export function coverageNote(area: string): string {
  if (area === 'san-francisco') return 'Data covers all of San Francisco.';
  return `Data covers the ${area.charAt(0).toUpperCase()}${area.slice(1)} so far.`;
}
