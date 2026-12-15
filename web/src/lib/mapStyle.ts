import type { ExpressionSpecification, FilterSpecification } from 'maplibre-gl';
import { yearProperty } from './years';

export const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';
export const INITIAL_CENTER: [number, number] = [-122.4148, 37.7599];
export const INITIAL_ZOOM = 14.5;

export const SOURCE_ID = 'buildings';
export const FILL_LAYER_ID = 'buildings-fill';
export const OUTLINE_LAYER_ID = 'buildings-outline';

export const CHANGE_COLORS = {
  arrivals: '#2BB3A3',
  departures: '#E8663D',
  both: '#E0A030',
  none: '#6E8388',
  selected: '#C9A8FF',
} as const;

const CHANGED_OPACITY = 0.85;
const UNCHANGED_OPACITY = 0.35;

/** Fill color from the year code: 1 teal, 2 coral, 3 amber, anything else slate. */
export function fillColorExpression(year: number): ExpressionSpecification {
  return [
    'match',
    ['get', yearProperty(year)],
    1,
    CHANGE_COLORS.arrivals,
    2,
    CHANGE_COLORS.departures,
    3,
    CHANGE_COLORS.both,
    CHANGE_COLORS.none,
  ];
}

/** Buildings with a change in the year are far more opaque than unchanged ones. */
export function fillOpacityExpression(year: number): ExpressionSpecification {
  return ['match', ['get', yearProperty(year)], [1, 2, 3], CHANGED_OPACITY, UNCHANGED_OPACITY];
}

/** Outline layer filter that matches only the selected building (nothing when null). */
export function selectedOutlineFilter(selectedId: string | null): FilterSpecification {
  return ['==', ['get', 'id'], selectedId ?? ''];
}
