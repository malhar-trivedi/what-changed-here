import type { Feature, MultiPolygon, Polygon } from 'geojson';
import type { BuildingCollection, BuildingProperties } from '../data/types';
import { boundsRectangle, collectionBounds, featureCentroid } from './geometry';

const feature = (geometry: Polygon | MultiPolygon): Feature<Polygon | MultiPolygon, BuildingProperties> => ({
  type: 'Feature',
  properties: { id: 'b', n: 1 },
  geometry,
});
const collection = (...geometries: (Polygon | MultiPolygon)[]): BuildingCollection => ({
  type: 'FeatureCollection',
  features: geometries.map(feature),
});

describe('featureCentroid', () => {
  it('is the middle of the bounding box of a polygon ring', () => {
    const square: Polygon = { type: 'Polygon', coordinates: [[[0, 0], [4, 0], [4, 2], [0, 2], [0, 0]]] };
    expect(featureCentroid(feature(square))).toEqual([2, 1]);
  });

  it('uses the bounding box, not the area centroid', () => {
    // The area centroid of this triangle is (2, 1); the middle of its bounding box is (3, 1.5).
    const triangle: Polygon = { type: 'Polygon', coordinates: [[[0, 0], [6, 0], [0, 3], [0, 0]]] };
    expect(featureCentroid(feature(triangle))).toEqual([3, 1.5]);
  });

  it('looks at the first ring only, so a hole does not matter', () => {
    const withHole: Polygon = {
      type: 'Polygon',
      coordinates: [
        [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]],
        [[1, 1], [2, 1], [2, 2], [1, 1]],
      ],
    };
    expect(featureCentroid(feature(withHole))).toEqual([5, 5]);
  });

  it('uses the first ring of the first polygon of a multipolygon', () => {
    const multi: MultiPolygon = {
      type: 'MultiPolygon',
      coordinates: [
        [[[0, 0], [2, 0], [2, 4], [0, 4], [0, 0]]],
        [[[100, 100], [110, 100], [110, 110], [100, 100]]],
      ],
    };
    expect(featureCentroid(feature(multi))).toEqual([1, 2]);
  });

  it('is null for a geometry with no ring', () => {
    expect(featureCentroid(feature({ type: 'Polygon', coordinates: [] }))).toBeNull();
    expect(featureCentroid(feature({ type: 'MultiPolygon', coordinates: [] }))).toBeNull();
  });
});

describe('collectionBounds', () => {
  it('is west, south, east, north over every polygon and multipolygon', () => {
    const bounds = collectionBounds(
      collection(
        { type: 'Polygon', coordinates: [[[-122.42, 37.76], [-122.41, 37.76], [-122.41, 37.77], [-122.42, 37.76]]] },
        {
          type: 'MultiPolygon',
          coordinates: [
            [[[-122.4, 37.75], [-122.399, 37.75], [-122.399, 37.751], [-122.4, 37.75]]],
            [[[-122.43, 37.78], [-122.429, 37.78], [-122.429, 37.781], [-122.43, 37.78]]],
          ],
        },
      ),
    );
    expect(bounds).toEqual([-122.43, 37.75, -122.399, 37.781]);
  });

  it('includes every ring, not only the first', () => {
    const bounds = collectionBounds(
      collection({
        type: 'Polygon',
        coordinates: [
          [[0, 0], [1, 0], [1, 1], [0, 0]],
          [[-5, -5], [-4, -5], [-4, -4], [-5, -5]],
        ],
      }),
    );
    expect(bounds).toEqual([-5, -5, 1, 1]);
  });

  it('is null when there are no buildings', () => {
    expect(collectionBounds(collection())).toBeNull();
  });
});

describe('boundsRectangle', () => {
  it('is a closed polygon around the bounds, starting south-west', () => {
    expect(boundsRectangle([-122.43, 37.75, -122.4, 37.78])).toEqual({
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'Polygon',
        coordinates: [[[-122.43, 37.75], [-122.4, 37.75], [-122.4, 37.78], [-122.43, 37.78], [-122.43, 37.75]]],
      },
    });
  });
});
