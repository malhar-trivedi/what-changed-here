import type { FeatureCollection, Point } from 'geojson';
import type {
  CircleLayerSpecification,
  ExpressionSpecification,
  FilterSpecification,
  GeoJSONSourceSpecification,
  SymbolLayerSpecification,
} from 'maplibre-gl';
import { CHANGE_COLORS } from './mapStyle';
import { PLACE_GROUPS, type PlaceProperties, type PlaceRow, type PlaceSelection } from './places';

// The places layers sit on one clustered GeoJSON source. They are added after every other layer, with no position,
// so the dots are drawn above the basemap labels and the building layers.

export const PLACES_SOURCE_ID = 'places';
export const PLACE_CLUSTER_LAYER_ID = 'places-clusters';
export const PLACE_CLUSTER_COUNT_LAYER_ID = 'places-cluster-count';
export const PLACE_DOT_LAYER_ID = 'places-dots';
export const PLACE_SELECTED_LAYER_ID = 'places-selected';

/** Every places layer, from the bottom up. */
export const PLACE_LAYER_IDS = [
  PLACE_CLUSTER_LAYER_ID,
  PLACE_CLUSTER_COUNT_LAYER_ID,
  PLACE_DOT_LAYER_ID,
  PLACE_SELECTED_LAYER_ID,
] as const;

/** The panel's dark teal, so a cluster reads as part of the app's chrome and not as a place of any group. */
const CLUSTER_COLOR = '#1F3A42';
const WHITE = '#FFFFFF';
/** The font the basemap's labels use, so the glyphs are already served. */
const FONT = 'Noto Sans Regular';

/** Clustering stops after zoom 14: from zoom 15 every place is a dot of its own. */
const CLUSTER_MAX_ZOOM = 14;
/** How far apart, in pixels, two places may be and still join one cluster. */
const CLUSTER_RADIUS_PX = 50;

export function placesSourceSpec(data: FeatureCollection<Point, PlaceProperties>): GeoJSONSourceSpecification {
  return {
    type: 'geojson',
    data,
    cluster: true,
    clusterMaxZoom: CLUSTER_MAX_ZOOM,
    clusterRadius: CLUSTER_RADIUS_PX,
  };
}

const isCluster: FilterSpecification = ['has', 'point_count'];
const isSingle: FilterSpecification = ['!', ['has', 'point_count']];

/** A layer that starts hidden when the places are switched off. */
const startHidden = (visible: boolean) => (visible ? {} : { layout: { visibility: 'none' as const } });

/** A circle for each cluster, larger the more places it holds. */
export const placeClusterLayer = (visible = true): CircleLayerSpecification => ({
  id: PLACE_CLUSTER_LAYER_ID,
  type: 'circle',
  source: PLACES_SOURCE_ID,
  filter: isCluster,
  paint: {
    'circle-color': CLUSTER_COLOR,
    'circle-radius': ['step', ['get', 'point_count'], 14, 25, 18, 100, 22, 500, 26],
    'circle-stroke-color': WHITE,
    'circle-stroke-width': 1.5,
  },
  ...startHidden(visible),
});

/** The number of places in each cluster, in white over its circle. It is never hidden by another label. */
export const placeClusterCountLayer = (visible = true): SymbolLayerSpecification => ({
  id: PLACE_CLUSTER_COUNT_LAYER_ID,
  type: 'symbol',
  source: PLACES_SOURCE_ID,
  filter: isCluster,
  layout: {
    'text-field': ['get', 'point_count_abbreviated'],
    'text-font': [FONT],
    'text-size': 12,
    'text-allow-overlap': true,
    'text-ignore-placement': true,
    ...(visible ? {} : { visibility: 'none' as const }),
  },
  paint: { 'text-color': WHITE },
});

/** Colors by group, as a `match` on the point's `g`; a group the table does not know takes the last color. */
const dotColorExpression = (): ExpressionSpecification => {
  const colorOf = (id: number) => PLACE_GROUPS.find((group) => group.id === id)?.color ?? CLUSTER_COLOR;
  return ['match', ['get', 'g'], 0, colorOf(0), 1, colorOf(1), 2, colorOf(2), 3, colorOf(3), colorOf(4)];
};

/** One dot per place that is not in a cluster: the color of its group, 5 px in radius at zoom 15, a white ring. */
export const placeDotLayer = (visible = true): CircleLayerSpecification => ({
  id: PLACE_DOT_LAYER_ID,
  type: 'circle',
  source: PLACES_SOURCE_ID,
  filter: isSingle,
  paint: {
    'circle-color': dotColorExpression(),
    'circle-radius': ['interpolate', ['linear'], ['zoom'], 15, 5, 17, 6.5, 19, 8],
    'circle-stroke-color': WHITE,
    'circle-stroke-width': 1.5,
  },
  ...startHidden(visible),
});

/** Filter that matches only the point of one row index (nothing when null; no row has the index -1). */
export function selectedPlaceFilter(i: number | null): FilterSpecification {
  return ['==', ['get', 'i'], i ?? -1];
}

/** A lavender ring, larger than the dot, around the selected place; it has no fill, so the dot shows through. */
export const placeSelectedLayer = (selected: number | null, visible = true): CircleLayerSpecification => ({
  id: PLACE_SELECTED_LAYER_ID,
  type: 'circle',
  source: PLACES_SOURCE_ID,
  filter: selectedPlaceFilter(selected),
  paint: {
    'circle-color': CHANGE_COLORS.selected,
    'circle-opacity': 0,
    'circle-radius': ['interpolate', ['linear'], ['zoom'], 15, 9, 17, 10.5, 19, 12],
    'circle-stroke-color': CHANGE_COLORS.selected,
    'circle-stroke-width': 3,
  },
  ...startHidden(visible),
});

/** What the map reports for a rendered feature: its properties and, for a point, its coordinates. */
type RenderedFeature = { properties?: Record<string, unknown> | null; geometry?: { type?: string; coordinates?: unknown } | null };

/** What is under a click: a place, or a cluster of places to zoom into. */
export type PlaceHit =
  | { kind: 'place'; place: PlaceSelection }
  | { kind: 'cluster'; clusterId: number; center: [lon: number, lat: number] };

const pointOf = (feature: RenderedFeature): [number, number] | null => {
  const coordinates = feature.geometry?.coordinates;
  if (!Array.isArray(coordinates)) return null;
  const [lon, lat] = coordinates as unknown[];
  return typeof lon === 'number' && typeof lat === 'number' ? [lon, lat] : null;
};

/**
 * The first feature under a click, in the order the map gives them (topmost first), that is a cluster with an id
 * and a center, or a place that is a row of `rows`. The place is placed where its row says, not where the tile
 * rounded it. Null when nothing is.
 */
export function pickPlaceHit(features: readonly RenderedFeature[], rows: readonly PlaceRow[]): PlaceHit | null {
  for (const feature of features) {
    const { cluster, cluster_id: clusterId, i } = feature.properties ?? {};
    if (cluster === true) {
      const center = pointOf(feature);
      if (typeof clusterId === 'number' && center) return { kind: 'cluster', clusterId, center };
    } else if (typeof i === 'number' && Number.isInteger(i)) {
      const row = rows[i];
      if (row) return { kind: 'place', place: { i, cx: row[0], cy: row[1] } };
    }
  }
  return null;
}
