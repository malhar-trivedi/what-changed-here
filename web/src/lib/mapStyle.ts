import type { ExpressionSpecification, FilterSpecification } from 'maplibre-gl';
import { yearCodeProperty } from './storefront';
import { yearProperty } from './years';

/** OpenFreeMap's colorful Liberty style: parks, water and landmarks are tinted, and its labels name them. */
export const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
/** The map opens fitted to the area the data covers, with this much room (in pixels) around it. */
export const FIT_PADDING_PX = 40;

/** The map is sandboxed to San Francisco: west, south, east, north. */
export const MAX_BOUNDS: [[number, number], [number, number]] = [
  [-122.56, 37.68],
  [-122.32, 37.86],
];
/** Low enough that a wide window shows the whole city (about 0.16 by 0.125 degrees). */
export const MIN_ZOOM = 11;

/**
 * The id of the first symbol (label or icon) layer of a basemap style, or undefined when it has none. Layers added
 * before this id are drawn under every label the style has.
 */
export function firstSymbolLayerId(layers: readonly { id: string; type: string }[]): string | undefined {
  return layers.find((layer) => layer.type === 'symbol')?.id;
}

export const SOURCE_ID = 'buildings';
export const FILL_LAYER_ID = 'buildings-fill';
/** The selection outline is a dark casing under a lavender line, both filtered to the selected id. */
export const OUTLINE_CASING_LAYER_ID = 'buildings-outline-casing';
export const OUTLINE_LAYER_ID = 'buildings-outline';
/** A thin line around the building under the mouse, drawn under the selection outline. */
export const HOVER_LAYER_ID = 'buildings-hover';
/** The dashed rectangle that bounds every building (`meta.bbox`), drawn under the building layers. */
export const COVERAGE_SOURCE_ID = 'coverage';
export const COVERAGE_LAYER_ID = 'coverage-outline';

export const CHANGE_COLORS = {
  arrivals: '#2BB3A3',
  departures: '#E8663D',
  both: '#E0A030',
  none: '#6E8388',
  selected: '#C9A8FF',
} as const;

export const CASING_COLOR = '#1F2A2E';
/** The panel's dark teal: a near-white line would vanish on the light basemap. */
export const HOVER_COLOR = '#1F3A42';
export const COVERAGE_COLOR = '#6E8388';

const CHANGED_OPACITY = 0.85;
/** Also the opacity of the legend's "No change" swatch, so the legend looks like the map. */
export const UNCHANGED_OPACITY = 0.35;

/**
 * The year code the fill is chosen from. With `storefrontOnly` it is the building's `s<year>` code, and a building
 * that has none (data from before M3) falls back to its `y<year>` code, so the map never goes blank.
 */
function yearCodeExpression(year: number, storefrontOnly: boolean): ExpressionSpecification {
  const code: ExpressionSpecification = ['get', yearCodeProperty(year, storefrontOnly)];
  return storefrontOnly ? ['coalesce', code, ['get', yearProperty(year)]] : code;
}

/** Fill color from the year code: 1 teal, 2 coral, 3 amber, anything else slate. */
export function fillColorExpression(year: number, storefrontOnly = false): ExpressionSpecification {
  return [
    'match',
    yearCodeExpression(year, storefrontOnly),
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
export function fillOpacityExpression(year: number, storefrontOnly = false): ExpressionSpecification {
  return ['match', yearCodeExpression(year, storefrontOnly), [1, 2, 3], CHANGED_OPACITY, UNCHANGED_OPACITY];
}

/** Layer filter that matches only the building with this id (nothing when null). */
export function idFilter(id: string | null): FilterSpecification {
  return ['==', ['get', 'id'], id ?? ''];
}

/** Outline layer filter that matches only the selected building (nothing when null). */
export const selectedOutlineFilter = idFilter;
