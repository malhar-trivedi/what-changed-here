import type { Feature, Polygon } from 'geojson';
import type { Bbox } from '../data/types';

/** The bounds as a closed polygon feature, ready to be drawn as an outline. */
export function boundsRectangle([west, south, east, north]: Bbox): Feature<Polygon> {
  return {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]],
    },
  };
}
