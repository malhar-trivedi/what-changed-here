import {
  PLACES_SOURCE_ID,
  PLACE_CLUSTER_COUNT_LAYER_ID,
  PLACE_CLUSTER_LAYER_ID,
  PLACE_DOT_LAYER_ID,
  PLACE_LAYER_IDS,
  PLACE_SELECTED_LAYER_ID,
  placeClusterCountLayer,
  placeClusterLayer,
  placeDotLayer,
  pickPlaceHit,
  placeSelectedLayer,
  placesSourceSpec,
  selectedPlaceFilter,
} from './placeLayers';
import { PLACE_GROUPS, placeFeatures, type PlaceRow } from './places';

describe('ids', () => {
  it('names the source places and each layer by what it draws', () => {
    expect(PLACES_SOURCE_ID).toBe('places');
    expect(PLACE_CLUSTER_LAYER_ID).toBe('places-clusters');
    expect(PLACE_CLUSTER_COUNT_LAYER_ID).toBe('places-cluster-count');
    expect(PLACE_DOT_LAYER_ID).toBe('places-dots');
    expect(PLACE_SELECTED_LAYER_ID).toBe('places-selected');
  });

  it('lists the layers from the bottom up: clusters, their counts, dots, the selected ring', () => {
    expect(PLACE_LAYER_IDS).toEqual([
      PLACE_CLUSTER_LAYER_ID,
      PLACE_CLUSTER_COUNT_LAYER_ID,
      PLACE_DOT_LAYER_ID,
      PLACE_SELECTED_LAYER_ID,
    ]);
  });
});

describe('placesSourceSpec', () => {
  it('is a clustered GeoJSON source that gives up clustering at zoom 15, so single dots show from zoom 15', () => {
    const data = placeFeatures([[-122.42, 37.76, 0, 'Cafe', null, null, null, null]], null);
    expect(placesSourceSpec(data)).toEqual({
      type: 'geojson',
      data,
      cluster: true,
      clusterMaxZoom: 14,
      clusterRadius: 50,
    });
  });
});

const builders = {
  clusters: placeClusterLayer,
  'cluster counts': placeClusterCountLayer,
  dots: placeDotLayer,
  'the selected ring': (visible?: boolean) => placeSelectedLayer(null, visible),
};

describe.each(Object.entries(builders))('the layer of %s', (_name, build) => {
  it('reads the places source and no tile layer', () => {
    const layer = build();
    expect(layer).toMatchObject({ source: 'places' });
    expect(layer).not.toHaveProperty('source-layer');
  });

  it('has no position of its own: it is added on top of the style, above every basemap label', () => {
    expect(build()).not.toHaveProperty('beforeId');
    expect(build()).not.toHaveProperty('minzoom');
  });
});

describe('placeClusterLayer', () => {
  it('draws only the clusters, as dark teal circles that grow with the number of places', () => {
    const layer = placeClusterLayer();
    expect(layer).toMatchObject({
      id: 'places-clusters',
      type: 'circle',
      filter: ['has', 'point_count'],
      paint: { 'circle-color': '#1F3A42' },
    });
    const radius = layer.paint?.['circle-radius'] as unknown[];
    expect(radius.slice(0, 2)).toEqual(['step', ['get', 'point_count']]);
    const sizes = radius.filter((_, index) => index >= 2 && index % 2 === 0) as number[];
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
    expect(new Set(sizes).size).toBeGreaterThan(1);
  });
});

describe('placeClusterCountLayer', () => {
  it('writes the abbreviated count of each cluster in white, in the basemap font', () => {
    expect(placeClusterCountLayer()).toMatchObject({
      id: 'places-cluster-count',
      type: 'symbol',
      filter: ['has', 'point_count'],
      layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Regular'] },
      paint: { 'text-color': '#FFFFFF' },
    });
  });

  it('never gives its text up to a collision with a label of the basemap', () => {
    expect(placeClusterCountLayer().layout).toMatchObject({ 'text-allow-overlap': true, 'text-ignore-placement': true });
  });
});

describe('placeDotLayer', () => {
  it('draws only the single places, never a cluster', () => {
    expect(placeDotLayer()).toMatchObject({ id: 'places-dots', type: 'circle', filter: ['!', ['has', 'point_count']] });
  });

  it('colors a dot by its group, with the color of the last group for any other value', () => {
    const color = placeDotLayer().paint?.['circle-color'] as unknown[];
    expect(color).toEqual([
      'match',
      ['get', 'g'],
      ...PLACE_GROUPS.slice(0, 4).flatMap(({ id, color: groupColor }) => [id, groupColor]),
      PLACE_GROUPS[4]?.color,
    ]);
  });

  it('gives every dot a white ring of 1.5 px', () => {
    expect(placeDotLayer().paint).toMatchObject({ 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 1.5 });
  });

  it('is 5 px in radius at zoom 15, where the dots begin, and grows as the map zooms in', () => {
    const radius = placeDotLayer().paint?.['circle-radius'] as unknown[];
    expect(radius.slice(0, 3)).toEqual(['interpolate', ['linear'], ['zoom']]);
    const stops = radius.slice(3) as number[];
    expect(stops.slice(0, 2)).toEqual([15, 5]);
    const zooms = stops.filter((_, index) => index % 2 === 0);
    const radii = stops.filter((_, index) => index % 2 === 1);
    expect(zooms).toEqual([...zooms].sort((a, b) => a - b));
    expect(radii[radii.length - 1]).toBeGreaterThan(5);
  });
});

describe('placeSelectedLayer', () => {
  it('is a lavender ring around the place of the selected row, larger than the dot, with nothing inside', () => {
    const layer = placeSelectedLayer(7);
    expect(layer).toMatchObject({
      id: 'places-selected',
      type: 'circle',
      filter: ['==', ['get', 'i'], 7],
      paint: { 'circle-stroke-color': '#C9A8FF', 'circle-opacity': 0 },
    });
    const dot = placeDotLayer().paint?.['circle-radius'] as unknown[];
    const ring = layer.paint?.['circle-radius'] as unknown[];
    expect(ring.slice(0, 3)).toEqual(['interpolate', ['linear'], ['zoom']]);
    expect((ring[4] as number) > (dot[4] as number)).toBe(true);
  });

  it('matches nothing when no place is selected', () => {
    expect(placeSelectedLayer(null).filter).toEqual(selectedPlaceFilter(null));
    expect(selectedPlaceFilter(null)).toEqual(['==', ['get', 'i'], -1]);
  });
});

describe('selectedPlaceFilter', () => {
  it('matches the point of one row index, the index in the whole list', () => {
    expect(selectedPlaceFilter(0)).toEqual(['==', ['get', 'i'], 0]);
    expect(selectedPlaceFilter(52000)).toEqual(['==', ['get', 'i'], 52000]);
  });
});

describe('hiding the layers', () => {
  it('starts every layer hidden when asked, and shows it otherwise', () => {
    for (const build of Object.values(builders)) {
      expect(build(false).layout).toMatchObject({ visibility: 'none' });
      expect(build().layout?.visibility).toBeUndefined();
      expect(build(true).layout?.visibility).toBeUndefined();
    }
  });
});

describe('pickPlaceHit', () => {
  const rows: PlaceRow[] = [
    [-122.42, 37.76, 0, 'Cafe', null, null, null, null],
    [-122.41, 37.77, 1, 'Shop', null, null, null, null],
  ];
  const dot = (i: unknown) => ({ properties: { i, g: 0 }, geometry: { type: 'Point', coordinates: [0, 0] } });
  const cluster = (clusterId: unknown, coordinates: unknown = [-122.4, 37.7]) => ({
    properties: { cluster: true, cluster_id: clusterId, point_count: 5 },
    geometry: { type: 'Point', coordinates },
  });

  it('is the place of the row a dot names, with the coordinates of the row', () => {
    expect(pickPlaceHit([dot(1)], rows)).toEqual({ kind: 'place', place: { i: 1, cx: -122.41, cy: 37.77 } });
  });

  it('is the cluster of a cluster feature, with its id and its center', () => {
    expect(pickPlaceHit([cluster(42, [-122.4, 37.7])], rows)).toEqual({ kind: 'cluster', clusterId: 42, center: [-122.4, 37.7] });
  });

  it('takes the first feature that is a hit, in the order the map gives them', () => {
    expect(pickPlaceHit([cluster(1), dot(0)], rows)).toMatchObject({ kind: 'cluster', clusterId: 1 });
    expect(pickPlaceHit([dot(1), dot(0)], rows)).toMatchObject({ kind: 'place', place: { i: 1 } });
  });

  it('skips what is not a hit and takes the next feature', () => {
    expect(pickPlaceHit([dot(7), dot('0'), dot(0.5), dot(-1), { properties: null }, {}, dot(0)], rows)).toMatchObject({
      kind: 'place',
      place: { i: 0 },
    });
    expect(pickPlaceHit([cluster('7'), cluster(undefined), cluster(3, [1]), cluster(3, 'here'), dot(1)], rows)).toMatchObject({
      kind: 'place',
      place: { i: 1 },
    });
  });

  it('is null when nothing is a hit', () => {
    expect(pickPlaceHit([], rows)).toBeNull();
    expect(pickPlaceHit([dot(2)], rows)).toBeNull();
    expect(pickPlaceHit([dot(0)], [])).toBeNull();
  });
});
