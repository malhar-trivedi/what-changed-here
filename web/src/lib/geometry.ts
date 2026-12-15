import type { Feature, MultiPolygon, Polygon, Position } from 'geojson';
import type { BuildingCollection } from '../data/types';

/** West, south, east, north in degrees. */
export type Bounds = [west: number, south: number, east: number, north: number];

type Area = Polygon | MultiPolygon;

function boundsOfPositions(positions: Iterable<Position>): Bounds | null {
  let bounds: Bounds | null = null;
  for (const [lon, lat] of positions) {
    if (lon === undefined || lat === undefined) continue;
    bounds = bounds
      ? [Math.min(bounds[0], lon), Math.min(bounds[1], lat), Math.max(bounds[2], lon), Math.max(bounds[3], lat)]
      : [lon, lat, lon, lat];
  }
  return bounds;
}

function* allPositions(geometry: Area): Generator<Position> {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  for (const polygon of polygons) for (const ring of polygon) yield* ring;
}

/** The middle of the bounding box of the feature's first ring (for a MultiPolygon, its first polygon's). */
export function featureCentroid({ geometry }: Feature<Area>): [number, number] | null {
  const firstRing = geometry.type === 'Polygon' ? geometry.coordinates[0] : geometry.coordinates[0]?.[0];
  const bounds = firstRing ? boundsOfPositions(firstRing) : null;
  return bounds ? [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2] : null;
}

/** The rectangle that bounds every building, or null when there are none. */
export function collectionBounds(buildings: BuildingCollection): Bounds | null {
  function* positions() {
    for (const { geometry } of buildings.features) yield* allPositions(geometry);
  }
  return boundsOfPositions(positions());
}

/** The bounds as a closed polygon feature, ready to be drawn as an outline. */
export function boundsRectangle([west, south, east, north]: Bounds): Feature<Polygon> {
  return {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]],
    },
  };
}
