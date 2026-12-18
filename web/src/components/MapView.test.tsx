import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import type { Meta, Selection } from '../data/types';
import { boundsRectangle } from '../lib/geometry';
import { fillColorExpression, fillOpacityExpression, idFilter, selectedOutlineFilter } from '../lib/mapStyle';
import { placesSourceSpec, selectedPlaceFilter } from '../lib/placeLayers';
import { placeFeatures, type PlaceRow } from '../lib/places';
import { MapView } from './MapView';

type Handler = (event?: unknown) => void;

const mocks = vi.hoisted(() => {
  /** What happened, in order: the protocol registered and a map made. */
  const order: string[] = [];
  class MockMap {
    static instances: MockMap[] = [];
    handlers: { type: string; layer: string | null; handler: Handler }[] = [];
    canvas = { style: { cursor: '' } };
    /** What a query over the building layer finds. */
    queryResult: unknown[] = [];
    /** What a query over the places layers finds. */
    placeResult: unknown[] = [];
    /** The layers of the basemap style, as `map.getStyle().layers` answers once the style has loaded. */
    styleLayers: Record<string, unknown>[] = [];
    getStyle = vi.fn(() => ({ layers: this.styleLayers }));
    constructor(public options: Record<string, unknown>) {
      MockMap.instances.push(this);
      order.push('map');
    }
    on = vi.fn((type: string, a: string | Handler, b?: Handler) => {
      if (typeof a === 'string' && b) this.handlers.push({ type, layer: a, handler: b });
      else if (typeof a === 'function') this.handlers.push({ type, layer: null, handler: a });
    });
    addControl = vi.fn();
    /** The sources added so far, each with the calls a GeoJSON source answers. */
    sources: Record<string, { setData: ReturnType<typeof vi.fn>; getClusterExpansionZoom: ReturnType<typeof vi.fn> }> = {};
    /** What `getClusterExpansionZoom` resolves to: the zoom at which a cluster falls apart. */
    expansionZoom = 16;
    addSource = vi.fn((id: string, _spec?: unknown) => {
      this.sources[id] = {
        setData: vi.fn(),
        getClusterExpansionZoom: vi.fn((_clusterId: number) => Promise.resolve(this.expansionZoom)),
      };
    });
    getSource = vi.fn((id: string) => this.sources[id]);
    removeSource = vi.fn();
    /** Like the real map, a layer joins the style: before `beforeId` when given, else on top. The array is replaced, never changed in place, so a list shared by several tests stays as it was. */
    addLayer = vi.fn((layer: Record<string, unknown>, beforeId?: string) => {
      const at = beforeId === undefined ? -1 : this.styleLayers.findIndex(({ id }) => id === beforeId);
      this.styleLayers = at < 0 ? [...this.styleLayers, layer] : [...this.styleLayers.slice(0, at), layer, ...this.styleLayers.slice(at)];
    });
    setPaintProperty = vi.fn();
    setLayoutProperty = vi.fn();
    setFilter = vi.fn();
    easeTo = vi.fn();
    fitBounds = vi.fn();
    zoom = 14.5;
    getZoom = () => this.zoom;
    getCanvas = () => this.canvas;
    /** Whether the buildings source has no request outstanding, as `map.isSourceLoaded` answers. */
    sourceLoaded = false;
    isSourceLoaded = vi.fn((_id: string) => this.sourceLoaded);
    queryRenderedFeatures = vi.fn((_point?: unknown, options?: { layers?: string[] }) =>
      options?.layers?.some((id) => id.startsWith('places-')) ? this.placeResult : this.queryResult,
    );
    remove = vi.fn();
    emit(type: string, layer: string | null = null, event: unknown = {}) {
      for (const h of this.handlers) if (h.type === type && h.layer === layer) h.handler(event);
    }
  }
  class MockAttributionControl {
    /** What MapLibre's own control does at the first drag: it folds its text into the (i) button. */
    _updateCompactMinimize = vi.fn();
    constructor(public options: unknown) {}
  }
  return { MockMap, MockAttributionControl, order, registerPmtilesProtocol: vi.fn(() => void order.push('register')) };
});

vi.mock('maplibre-gl', () => ({
  Map: mocks.MockMap,
  AttributionControl: mocks.MockAttributionControl,
  addProtocol: vi.fn(),
}));

// The source spec stays real; only the one-time protocol registration is watched.
vi.mock('../lib/buildingSource', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/buildingSource')>()),
  registerPmtilesProtocol: mocks.registerPmtilesProtocol,
}));

const meta: Meta = {
  area: 'san-francisco',
  registry_as_of: '2026-12-14',
  overture_release: '2026-11-18.0',
  first_year: 2014,
  last_year: 2026,
  building_count: 2,
  tenant_count: 4,
  bbox: [-122.514, 37.708, -122.357, 37.833],
  tiles: { file: 'buildings.pmtiles', layer: 'buildings', minzoom: 11, maxzoom: 16 },
  neighborhood_count: 2,
};

/** A selection; the center is the middle of a building near the Mission. */
const selection = (id: string, cx = -122.4095, cy = 37.7605): Selection => ({ id, nb: 'mission', cx, cy });

/** What the map reports for a rendered piece of a building. */
const tileFeature = (id: string, cx = -122.4095, cy = 37.7605, nb = 'mission') => ({
  properties: { id, nb, cx, cy },
});

const lastMap = () => mocks.MockMap.instances[mocks.MockMap.instances.length - 1] as InstanceType<typeof mocks.MockMap>;
const layerCall = (map: InstanceType<typeof mocks.MockMap>, id: string) =>
  map.addLayer.mock.calls.map(([layer]) => layer as Record<string, unknown>).find((layer) => layer.id === id);

type Props = ComponentProps<typeof MapView>;

function renderMap(props: Partial<Props> = {}) {
  const onSelect = vi.fn();
  const base: Props = { meta, year: 2020, storefrontOnly: false, selection: null, onSelect, ...props };
  const view = render(<MapView {...base} />);
  /** Renders again with some props changed and the others kept. */
  const update = (next: Partial<Props>) => {
    Object.assign(base, next);
    view.rerender(<MapView {...base} />);
  };
  return { ...view, onSelect, update, map: lastMap() };
}

beforeEach(() => {
  mocks.MockMap.instances.length = 0;
  mocks.order.length = 0;
  mocks.registerPmtilesProtocol.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('MapView', () => {
  it('creates a map with the OpenFreeMap Liberty style', () => {
    const { map } = renderMap();
    expect(mocks.MockMap.instances).toHaveLength(1);
    expect(map.options).toMatchObject({ style: 'https://tiles.openfreemap.org/styles/liberty' });
    expect(map.options.container).toBeInstanceOf(HTMLElement);
  });

  it('opens on the whole area of the data: it fits meta.bbox, with 40 px of padding, instead of a fixed center', () => {
    const { map } = renderMap();
    expect(map.options).toMatchObject({ bounds: meta.bbox, fitBoundsOptions: { padding: 40 } });
    expect(map.options).not.toHaveProperty('center');
    expect(map.options).not.toHaveProperty('zoom');
  });

  describe('the attribution control', () => {
    const controlOf = (map: ReturnType<typeof lastMap>) =>
      map.addControl.mock.calls[0]?.[0] as InstanceType<typeof mocks.MockAttributionControl>;

    it('is a compact control at the top right', () => {
      const { map } = renderMap();
      expect(controlOf(map)).toBeInstanceOf(mocks.MockAttributionControl);
      expect(controlOf(map).options).toEqual({ compact: true });
      expect(map.addControl.mock.calls[0]?.[1]).toBe('top-right');
    });

    // MapLibre opens a compact credit when the basemap's credit arrives, and folds it at the first drag. Open, its text
    // is 350 px wide and would run under the place chips, so it is folded once the style has loaded: the credit stays
    // one click away on its (i) button.
    it('is folded into its button once the style has loaded, as it is after a drag, and not before', () => {
      const { map } = renderMap();
      expect(controlOf(map)._updateCompactMinimize).not.toHaveBeenCalled();
      map.emit('load');
      expect(controlOf(map)._updateCompactMinimize).toHaveBeenCalledTimes(1);
    });

    // `_updateCompactMinimize` is a private name of MapLibre: a version without it, or one where it throws, must cost
    // only the fold. `fire` has no try/catch, so an error in the load handler would skip the rest of it: no layers, a
    // map that is never ready, and clicks that do nothing.
    it('leaves the rest of the load handler alone when the control has no such method', () => {
      const { map, onSelect } = renderMap();
      delete (controlOf(map) as { _updateCompactMinimize?: unknown })._updateCompactMinimize;
      expect(() => map.emit('load')).not.toThrow();
      expect(map.addLayer.mock.calls.map(([layer]) => (layer as { id: string }).id)).toEqual([
        'coverage-outline',
        'buildings-fill',
        'buildings-hover',
        'buildings-outline-casing',
        'buildings-outline',
      ]);
      map.queryResult = [tileFeature('b1')];
      map.emit('click', null, { point: { x: 10, y: 20 } });
      expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'b1' }));
    });

    it('leaves the rest of the load handler alone when the method throws', () => {
      const { map, onSelect } = renderMap({ selection: selection('b1', -122.41, 37.76) });
      controlOf(map)._updateCompactMinimize.mockImplementation(() => {
        throw new TypeError('x is not a function');
      });
      expect(() => map.emit('load')).not.toThrow();
      expect(map.addLayer).toHaveBeenCalledTimes(5);
      expect(map.easeTo).toHaveBeenCalledWith(expect.objectContaining({ center: [-122.41, 37.76] }));
      map.queryResult = [tileFeature('b2')];
      map.emit('click', null, { point: { x: 10, y: 20 } });
      expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'b2' }));
    });

    it('is folded last, after the layers are added and the camera has gone to a waiting selection', () => {
      const { map } = renderMap({ selection: selection('b1') });
      map.emit('load');
      const fold = controlOf(map)._updateCompactMinimize.mock.invocationCallOrder[0]!;
      expect(fold).toBeGreaterThan(Math.max(...map.addLayer.mock.invocationCallOrder));
      expect(fold).toBeGreaterThan(Math.max(...map.easeTo.mock.invocationCallOrder));
    });

    it('is folded only at the first load: a credit the user opened later stays open', () => {
      const { map } = renderMap();
      map.emit('load');
      map.emit('moveend');
      map.emit('sourcedata', null, { sourceId: 'places' });
      expect(controlOf(map)._updateCompactMinimize).toHaveBeenCalledTimes(1);
    });
  });

  it('keeps the map inside San Francisco', () => {
    const { map } = renderMap();
    expect(map.options).toMatchObject({
      maxBounds: [[-122.56, 37.68], [-122.32, 37.86]],
      minZoom: 11,
    });
  });

  it('registers the pmtiles protocol before it makes the map', () => {
    renderMap();
    expect(mocks.order).toEqual(['register', 'map']);
  });

  it('adds nothing until the style has loaded', () => {
    const { map } = renderMap();
    expect(map.addSource).not.toHaveBeenCalled();
    expect(map.addLayer).not.toHaveBeenCalled();
  });

  it('adds the buildings as a vector source over the pmtiles file', () => {
    const { map } = renderMap();
    map.emit('load');
    expect(map.addSource).toHaveBeenCalledWith('buildings', {
      type: 'vector',
      url: `pmtiles://${window.location.origin}/data/buildings.pmtiles`,
      minzoom: 11,
      maxzoom: 16,
    });
  });

  it('adds the coverage rectangle from meta.bbox as its own source, not from any building geometry', () => {
    const { map } = renderMap();
    map.emit('load');
    expect(map.addSource).toHaveBeenCalledTimes(2);
    expect(map.addSource).toHaveBeenCalledWith('coverage', {
      type: 'geojson',
      data: boundsRectangle(meta.bbox),
    });
  });

  it('adds the layers bottom to top: coverage outline, fill, hover line, casing, lavender outline', () => {
    const { map } = renderMap();
    map.emit('load');
    expect(map.addLayer.mock.calls.map(([layer]) => (layer as { id: string }).id)).toEqual([
      'coverage-outline',
      'buildings-fill',
      'buildings-hover',
      'buildings-outline-casing',
      'buildings-outline',
    ]);
  });

  describe('under the basemap labels', () => {
    /** A Liberty-like basemap: a flat building, a 3D building, a park, then the first label. */
    const basemapLayers = [
      { id: 'background', type: 'background' },
      { id: 'park', type: 'fill', source: 'openmaptiles', 'source-layer': 'park' },
      { id: 'building', type: 'fill', source: 'openmaptiles', 'source-layer': 'building' },
      { id: 'building-3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building' },
      { id: 'park-name', type: 'symbol', source: 'openmaptiles', 'source-layer': 'poi' },
      { id: 'street-name', type: 'symbol', source: 'openmaptiles', 'source-layer': 'transportation_name' },
    ];
    const ourLayerIds = [
      'coverage-outline',
      'buildings-fill',
      'buildings-hover',
      'buildings-outline-casing',
      'buildings-outline',
    ];

    it('adds the coverage layer and every building layer before the first symbol layer, in the same order', () => {
      const { map } = renderMap();
      map.styleLayers = basemapLayers;
      map.emit('load');
      expect(map.addLayer.mock.calls.map(([layer, beforeId]) => [(layer as { id: string }).id, beforeId])).toEqual(
        ourLayerIds.map((id) => [id, 'park-name']),
      );
    });

    it('reads the basemap layers from the style once it has loaded, not before', () => {
      const { map } = renderMap();
      expect(map.getStyle).not.toHaveBeenCalled();
      map.emit('load');
      expect(map.getStyle).toHaveBeenCalled();
    });

    it('hides every basemap layer that draws buildings, and no other layer', () => {
      const { map } = renderMap();
      map.styleLayers = basemapLayers;
      map.emit('load');
      expect(map.setLayoutProperty.mock.calls).toEqual([
        ['building', 'visibility', 'none'],
        ['building-3d', 'visibility', 'none'],
      ]);
    });

    it('does not hide the registry buildings, even when their tile layer is also named building', () => {
      const { map } = renderMap({ meta: { ...meta, tiles: { ...meta.tiles, layer: 'building' } } });
      map.styleLayers = basemapLayers;
      map.emit('load');
      const hidden = map.setLayoutProperty.mock.calls.map(([id]) => id);
      for (const id of ourLayerIds) expect(hidden).not.toContain(id);
    });

    it('adds the layers with no position when the basemap has no symbol layer', () => {
      const { map } = renderMap();
      map.styleLayers = basemapLayers.filter((layer) => layer.type !== 'symbol');
      map.emit('load');
      expect(map.addLayer).toHaveBeenCalledTimes(5);
      for (const call of map.addLayer.mock.calls) expect(call[1]).toBeUndefined();
    });

    it('adds the layers with no position when the style has no layers at all', () => {
      const { map } = renderMap();
      map.emit('load');
      expect(map.addLayer).toHaveBeenCalledTimes(5);
      for (const call of map.addLayer.mock.calls) expect(call[1]).toBeUndefined();
      expect(map.setLayoutProperty).not.toHaveBeenCalled();
    });

    it('still updates the paint and the filters by layer id after the layers sit below the labels', () => {
      const { map, update } = renderMap({ year: 2020 });
      map.styleLayers = basemapLayers;
      map.emit('load');
      update({ year: 2018, selection: selection('b1') });
      expect(map.setPaintProperty).toHaveBeenCalledWith('buildings-fill', 'fill-color', fillColorExpression(2018));
      expect(map.setFilter).toHaveBeenCalledWith('buildings-outline', selectedOutlineFilter('b1'));
      expect(map.setFilter).toHaveBeenCalledWith('buildings-outline-casing', selectedOutlineFilter('b1'));
    });
  });

  it('reads every building layer from the tile layer that meta.json names, and the coverage from no tile layer', () => {
    const { map } = renderMap({ meta: { ...meta, tiles: { ...meta.tiles, layer: 'footprints' } } });
    map.emit('load');
    for (const id of ['buildings-fill', 'buildings-hover', 'buildings-outline-casing', 'buildings-outline']) {
      expect(layerCall(map, id), id).toMatchObject({ source: 'buildings', 'source-layer': 'footprints' });
    }
    expect(layerCall(map, 'coverage-outline')).not.toHaveProperty('source-layer');
  });

  it('adds the coverage outline as a thin dashed slate line', () => {
    const { map } = renderMap();
    map.emit('load');
    expect(layerCall(map, 'coverage-outline')).toEqual({
      id: 'coverage-outline',
      type: 'line',
      source: 'coverage',
      paint: { 'line-color': '#6E8388', 'line-width': 1, 'line-dasharray': [2, 2] },
    });
  });

  it('adds a fill layer colored by the selected year', () => {
    const { map } = renderMap({ year: 2021 });
    map.emit('load');
    expect(layerCall(map, 'buildings-fill')).toEqual({
      id: 'buildings-fill',
      type: 'fill',
      source: 'buildings',
      'source-layer': 'buildings',
      paint: {
        'fill-color': fillColorExpression(2021),
        'fill-opacity': fillOpacityExpression(2021),
      },
    });
  });

  it('adds a lavender 2.5 px outline layer driven by the selected id', () => {
    const { map } = renderMap({ selection: selection('b1') });
    map.emit('load');
    expect(layerCall(map, 'buildings-outline')).toEqual({
      id: 'buildings-outline',
      type: 'line',
      source: 'buildings',
      'source-layer': 'buildings',
      filter: selectedOutlineFilter('b1'),
      paint: { 'line-color': '#C9A8FF', 'line-width': 2.5 },
    });
  });

  it('adds a dark 5 px casing under the outline, driven by the same selected id', () => {
    const { map } = renderMap({ selection: selection('b1') });
    map.emit('load');
    expect(layerCall(map, 'buildings-outline-casing')).toEqual({
      id: 'buildings-outline-casing',
      type: 'line',
      source: 'buildings',
      'source-layer': 'buildings',
      filter: selectedOutlineFilter('b1'),
      paint: { 'line-color': '#1F2A2E', 'line-width': 5 },
    });
  });

  it('only swaps the paint expressions when the year changes', () => {
    const { map, update } = renderMap({ year: 2020 });
    map.emit('load');
    update({ year: 2018 });
    expect(map.setPaintProperty).toHaveBeenCalledWith('buildings-fill', 'fill-color', fillColorExpression(2018));
    expect(map.setPaintProperty).toHaveBeenCalledWith('buildings-fill', 'fill-opacity', fillOpacityExpression(2018));
    expect(mocks.MockMap.instances).toHaveLength(1);
    expect(map.addSource).toHaveBeenCalledTimes(2);
    expect(map.removeSource).not.toHaveBeenCalled();
    expect(map.remove).not.toHaveBeenCalled();
  });

  describe('storefront filter', () => {
    // What the map reads for a year: the storefront code, or the all-registrations code when a building has none.
    const storefrontCode = (year: number) => ['coalesce', ['get', `s${year}`], ['get', `y${year}`]];
    const allCode = (year: number) => ['get', `y${year}`];
    /** The expression input (the property the colors are chosen from) of every paint call for one property. */
    const inputsPainted = (map: ReturnType<typeof lastMap>, property: string) =>
      map.setPaintProperty.mock.calls
        .filter(([, name]) => name === property)
        .map(([, , expression]) => (expression as unknown[])[1]);

    it('adds the fill layer reading the storefront codes when it starts on', () => {
      const { map } = renderMap({ year: 2021, storefrontOnly: true });
      map.emit('load');
      expect(layerCall(map, 'buildings-fill')).toMatchObject({
        paint: {
          'fill-color': fillColorExpression(2021, true),
          'fill-opacity': fillOpacityExpression(2021, true),
        },
      });
      const paint = (layerCall(map, 'buildings-fill') as { paint: Record<string, unknown[]> }).paint;
      expect(paint['fill-color']?.[1]).toEqual(storefrontCode(2021));
      expect(paint['fill-opacity']?.[1]).toEqual(storefrontCode(2021));
    });

    it('swaps both paint expressions when the filter changes, without touching the source', () => {
      const { map, update } = renderMap({ year: 2020, storefrontOnly: false });
      map.emit('load');
      update({ storefrontOnly: true });
      expect(map.setPaintProperty).toHaveBeenCalledWith('buildings-fill', 'fill-color', fillColorExpression(2020, true));
      expect(map.setPaintProperty).toHaveBeenCalledWith(
        'buildings-fill',
        'fill-opacity',
        fillOpacityExpression(2020, true),
      );
      expect(inputsPainted(map, 'fill-color')).toEqual([storefrontCode(2020)]);
      expect(inputsPainted(map, 'fill-opacity')).toEqual([storefrontCode(2020)]);
      update({ storefrontOnly: false });
      expect(inputsPainted(map, 'fill-color')).toEqual([storefrontCode(2020), allCode(2020)]);
      expect(inputsPainted(map, 'fill-opacity')).toEqual([storefrontCode(2020), allCode(2020)]);
      expect(map.setPaintProperty).toHaveBeenCalledTimes(4);
      // Same map, same sources: nothing is reloaded or recomputed.
      expect(mocks.MockMap.instances).toHaveLength(1);
      expect(map.addSource).toHaveBeenCalledTimes(2);
      expect(map.removeSource).not.toHaveBeenCalled();
      expect(map.remove).not.toHaveBeenCalled();
    });

    it('keeps the filter when the year changes afterwards', () => {
      const { map, update } = renderMap({ year: 2020, storefrontOnly: true });
      map.emit('load');
      update({ year: 2018 });
      expect(map.setPaintProperty).toHaveBeenCalledWith('buildings-fill', 'fill-color', fillColorExpression(2018, true));
      expect(inputsPainted(map, 'fill-color')).toEqual([storefrontCode(2018)]);
    });

    it('does not touch layers for a filter change before the style has loaded, then loads with it', () => {
      const { map, update } = renderMap({ storefrontOnly: false });
      update({ storefrontOnly: true });
      expect(map.setPaintProperty).not.toHaveBeenCalled();
      map.emit('load');
      expect(layerCall(map, 'buildings-fill')).toMatchObject({
        paint: { 'fill-color': fillColorExpression(2020, true) },
      });
      const paint = (layerCall(map, 'buildings-fill') as { paint: Record<string, unknown[]> }).paint;
      expect(paint['fill-color']?.[1]).toEqual(storefrontCode(2020));
    });
  });

  it('does not touch layers for a year change before the style has loaded', () => {
    const { map, update } = renderMap({ year: 2020 });
    update({ year: 2018 });
    expect(map.setPaintProperty).not.toHaveBeenCalled();
    map.emit('load');
    expect(layerCall(map, 'buildings-fill')).toMatchObject({
      paint: { 'fill-color': fillColorExpression(2018) },
    });
  });

  it('moves the outline and its casing when the selection changes', () => {
    const { map, update } = renderMap();
    map.emit('load');
    update({ selection: selection('b1') });
    expect(map.setFilter).toHaveBeenCalledWith('buildings-outline', selectedOutlineFilter('b1'));
    expect(map.setFilter).toHaveBeenCalledWith('buildings-outline-casing', selectedOutlineFilter('b1'));
    update({ selection: null });
    expect(map.setFilter).toHaveBeenCalledWith('buildings-outline', selectedOutlineFilter(null));
    expect(map.setFilter).toHaveBeenCalledWith('buildings-outline-casing', selectedOutlineFilter(null));
  });

  describe('click', () => {
    it('reports the id, neighborhood and center of the building under the click', () => {
      const { map, onSelect } = renderMap();
      map.emit('load');
      map.queryResult = [tileFeature('b1', -122.4095, 37.7605, 'mission')];
      map.emit('click', null, { point: { x: 10, y: 20 } });
      expect(map.queryRenderedFeatures).toHaveBeenCalledWith({ x: 10, y: 20 }, { layers: ['buildings-fill'] });
      expect(onSelect).toHaveBeenCalledTimes(1);
      expect(onSelect).toHaveBeenCalledWith({ id: 'b1', nb: 'mission', cx: -122.4095, cy: 37.7605 });
    });

    it('takes the first rendered feature that has a string id and a numeric center', () => {
      const { map, onSelect } = renderMap();
      map.emit('load');
      map.queryResult = [
        { properties: { id: 'no-center', nb: 'mission' } },
        { properties: { id: 7, nb: 'mission', cx: 1, cy: 2 } },
        tileFeature('b2', -122.41, 37.76, 'soma'),
        tileFeature('b3'),
      ];
      map.emit('click', null, { point: { x: 1, y: 1 } });
      expect(onSelect).toHaveBeenCalledWith({ id: 'b2', nb: 'soma', cx: -122.41, cy: 37.76 });
    });

    it('reports null when the click lands on empty map', () => {
      const { map, onSelect } = renderMap({ selection: selection('b1') });
      map.emit('load');
      map.queryResult = [];
      map.emit('click', null, { point: { x: 0, y: 0 } });
      expect(onSelect).toHaveBeenCalledWith(null);
    });

    it('reports null when no rendered feature has what a selection needs', () => {
      const { map, onSelect } = renderMap();
      map.emit('load');
      map.queryResult = [{ properties: { id: 'b1' } }];
      map.emit('click', null, { point: { x: 0, y: 0 } });
      expect(onSelect).toHaveBeenCalledWith(null);
    });

    it('only picks buildings: the coverage outline never takes a click', () => {
      const { map } = renderMap();
      map.emit('load');
      map.emit('click', null, { point: { x: 1, y: 1 } });
      const options = map.queryRenderedFeatures.mock.calls[0]?.[1] as { layers: string[] };
      expect(options.layers).toEqual(['buildings-fill']);
      expect(options.layers).not.toContain('coverage-outline');
    });

    it('does nothing before the style has loaded', () => {
      const { map, onSelect } = renderMap();
      map.queryResult = [tileFeature('b1')];
      map.emit('click', null, { point: { x: 1, y: 1 } });
      expect(onSelect).not.toHaveBeenCalled();
    });

    it('only reports: the map does not move until the parent has made it the selection', () => {
      const { map } = renderMap();
      map.emit('load');
      map.queryResult = [tileFeature('b1')];
      map.emit('click', null, { point: { x: 10, y: 20 } });
      expect(map.easeTo).not.toHaveBeenCalled();
    });
  });

  describe('hover', () => {
    const hoverCalls = (map: ReturnType<typeof lastMap>) =>
      map.setFilter.mock.calls.filter(([layer]) => layer === 'buildings-hover');
    const hover = (map: ReturnType<typeof lastMap>, id: string | null) =>
      map.emit('mousemove', 'buildings-fill', { features: id === null ? [] : [{ properties: { id } }] });

    it('starts with the hover line matching nothing', () => {
      const { map } = renderMap();
      map.emit('load');
      expect(layerCall(map, 'buildings-hover')).toMatchObject({ filter: idFilter(null) });
    });

    it('outlines the building under the mouse, by its id', () => {
      const { map } = renderMap();
      map.emit('load');
      hover(map, 'b1');
      expect(map.setFilter).toHaveBeenCalledWith('buildings-hover', idFilter('b1'));
    });

    it('does not touch the map again while the mouse stays over the same building', () => {
      const { map } = renderMap();
      map.emit('load');
      hover(map, 'b1');
      hover(map, 'b1');
      hover(map, 'b1');
      expect(hoverCalls(map)).toHaveLength(1);
    });

    it('moves the line when the mouse moves to another building', () => {
      const { map } = renderMap();
      map.emit('load');
      hover(map, 'b1');
      hover(map, 'b2');
      expect(hoverCalls(map).map(([, filter]) => filter)).toEqual([idFilter('b1'), idFilter('b2')]);
    });

    it('clears the line when the mouse leaves the buildings', () => {
      const { map } = renderMap();
      map.emit('load');
      hover(map, 'b1');
      map.emit('mouseleave', 'buildings-fill');
      expect(map.setFilter).toHaveBeenLastCalledWith('buildings-hover', idFilter(null));
    });

    it('clears the line when a move reports no building', () => {
      const { map } = renderMap();
      map.emit('load');
      hover(map, 'b1');
      hover(map, null);
      expect(map.setFilter).toHaveBeenLastCalledWith('buildings-hover', idFilter(null));
    });

    it('leaves the hover line alone before the style has loaded', () => {
      const { map } = renderMap();
      hover(map, 'b1');
      map.emit('mouseleave', 'buildings-fill');
      expect(map.setFilter).not.toHaveBeenCalled();
    });

    it('keeps the pointer cursor behavior', () => {
      const { map } = renderMap();
      map.emit('load');
      map.emit('mouseenter', 'buildings-fill');
      expect(map.canvas.style.cursor).toBe('pointer');
      map.emit('mouseleave', 'buildings-fill');
      expect(map.canvas.style.cursor).toBe('');
    });

    describe('after the camera moves under a still pointer', () => {
      const moveTo = (map: ReturnType<typeof lastMap>, id: string | null, point = { x: 5, y: 6 }) =>
        map.emit('mousemove', 'buildings-fill', {
          point,
          features: id === null ? [] : [{ properties: { id } }],
        });

      it('moves the hover line to the building now under the last pointer position', () => {
        const { map } = renderMap();
        map.emit('load');
        moveTo(map, 'b1');
        map.queryResult = [{ properties: { id: 'b2' } }];
        map.emit('moveend');
        expect(map.queryRenderedFeatures).toHaveBeenCalledWith({ x: 5, y: 6 }, { layers: ['buildings-fill'] });
        expect(map.setFilter).toHaveBeenLastCalledWith('buildings-hover', idFilter('b2'));
      });

      it('clears the hover line and the pointer cursor when nothing is under the pointer any more', () => {
        const { map } = renderMap();
        map.emit('load');
        moveTo(map, 'b1');
        map.emit('mouseenter', 'buildings-fill');
        expect(map.canvas.style.cursor).toBe('pointer');
        map.queryResult = [];
        map.emit('moveend');
        expect(map.setFilter).toHaveBeenLastCalledWith('buildings-hover', idFilter(null));
        expect(map.canvas.style.cursor).toBe('');
      });

      it('shows the pointer cursor when a building has moved under the pointer', () => {
        const { map } = renderMap();
        map.emit('load');
        moveTo(map, null);
        expect(map.canvas.style.cursor).toBe('');
        map.queryResult = [{ properties: { id: 'b1' } }];
        map.emit('moveend');
        expect(map.setFilter).toHaveBeenLastCalledWith('buildings-hover', idFilter('b1'));
        expect(map.canvas.style.cursor).toBe('pointer');
      });

      it('does not touch the hover line again while the same building is still under the pointer', () => {
        const { map } = renderMap();
        map.emit('load');
        moveTo(map, 'b1');
        map.queryResult = [{ properties: { id: 'b1' } }];
        map.emit('moveend');
        map.emit('moveend');
        expect(hoverCalls(map)).toHaveLength(1);
      });

      it('forgets the pointer when the mouse leaves the buildings', () => {
        const { map } = renderMap();
        map.emit('load');
        moveTo(map, 'b1');
        map.emit('mouseleave', 'buildings-fill');
        const hoverCallsBefore = hoverCalls(map).length;
        map.queryResult = [{ properties: { id: 'b2' } }];
        map.emit('moveend');
        expect(map.queryRenderedFeatures).not.toHaveBeenCalled();
        expect(hoverCalls(map)).toHaveLength(hoverCallsBefore);
        expect(map.canvas.style.cursor).toBe('');
      });

      it('does nothing before the mouse has moved over the map', () => {
        const { map } = renderMap();
        map.emit('load');
        map.queryResult = [{ properties: { id: 'b1' } }];
        map.emit('moveend');
        expect(map.queryRenderedFeatures).not.toHaveBeenCalled();
        expect(hoverCalls(map)).toHaveLength(0);
        expect(map.canvas.style.cursor).toBe('');
      });

      it('does nothing before the style has loaded', () => {
        const { map } = renderMap();
        moveTo(map, 'b1');
        map.queryResult = [{ properties: { id: 'b2' } }];
        map.emit('moveend');
        expect(map.queryRenderedFeatures).not.toHaveBeenCalled();
        expect(map.setFilter).not.toHaveBeenCalled();
        expect(map.canvas.style.cursor).toBe('');
      });
    });

    describe('on a device that cannot hover', () => {
      it('asks whether the primary input can hover', () => {
        const matchMedia = vi.fn(() => ({ matches: true }));
        vi.stubGlobal('matchMedia', matchMedia);
        const { map } = renderMap();
        map.emit('load');
        expect(matchMedia).toHaveBeenCalledWith('(hover: hover)');
      });

      it('ignores mouse moves and camera moves', () => {
        vi.stubGlobal('matchMedia', () => ({ matches: false }));
        const { map } = renderMap();
        map.emit('load');
        hover(map, 'b1');
        map.emit('mousemove', 'buildings-fill', { point: { x: 5, y: 6 }, features: [{ properties: { id: 'b1' } }] });
        map.queryResult = [{ properties: { id: 'b2' } }];
        map.emit('moveend');
        expect(hoverCalls(map)).toHaveLength(0);
        expect(map.queryRenderedFeatures).not.toHaveBeenCalled();
      });

      it('still shows the pointer cursor on mouseenter and clears it on mouseleave', () => {
        vi.stubGlobal('matchMedia', () => ({ matches: false }));
        const { map } = renderMap();
        map.emit('load');
        map.emit('mouseenter', 'buildings-fill');
        expect(map.canvas.style.cursor).toBe('pointer');
        map.emit('mouseleave', 'buildings-fill');
        expect(map.canvas.style.cursor).toBe('');
      });
    });
  });

  describe('camera', () => {
    const paddingOfCall = (map: ReturnType<typeof lastMap>, index: number) =>
      (map.easeTo.mock.calls[index]?.[0] as { padding: Record<string, number> }).padding;

    it('eases to the selection center, zooming in to 16.5 and leaving room for the right panel', () => {
      vi.stubGlobal('innerWidth', 1280);
      vi.stubGlobal('innerHeight', 800);
      const { map, update } = renderMap();
      map.emit('load');
      update({ selection: selection('b1', -122.4095, 37.7605) });
      expect(map.easeTo).toHaveBeenCalledTimes(1);
      expect(map.easeTo).toHaveBeenCalledWith({
        center: [-122.4095, 37.7605],
        zoom: 16.5,
        duration: 500,
        padding: { top: 0, left: 0, bottom: 0, right: 360 },
      });
    });

    it('flies to a selection made elsewhere, such as an address search, not only to a click', () => {
      const { map, update } = renderMap();
      map.emit('load');
      expect(map.easeTo).not.toHaveBeenCalled();
      update({ selection: selection('found', -122.44, 37.78) });
      expect(map.easeTo).toHaveBeenCalledWith(expect.objectContaining({ center: [-122.44, 37.78] }));
    });

    it('flies for a click once the parent has made the clicked building the selection', () => {
      const { map, onSelect, update } = renderMap();
      map.emit('load');
      map.queryResult = [tileFeature('b1', -122.41, 37.76)];
      map.emit('click', null, { point: { x: 10, y: 20 } });
      update({ selection: onSelect.mock.calls[0]?.[0] as Selection });
      expect(map.easeTo).toHaveBeenCalledTimes(1);
      expect(map.easeTo).toHaveBeenCalledWith(expect.objectContaining({ center: [-122.41, 37.76] }));
    });

    it('flies again when the selection moves to another building', () => {
      const { map, update } = renderMap();
      map.emit('load');
      update({ selection: selection('b1', -122.41, 37.76) });
      update({ selection: selection('b2', -122.42, 37.77) });
      expect(map.easeTo).toHaveBeenCalledTimes(2);
      expect(map.easeTo).toHaveBeenLastCalledWith(expect.objectContaining({ center: [-122.42, 37.77] }));
    });

    it('does not fly again when the same building is set once more', () => {
      const { map, update } = renderMap();
      map.emit('load');
      update({ selection: selection('b1') });
      update({ selection: { ...selection('b1'), cx: -122.5 } });
      update({ selection: selection('b1') });
      expect(map.easeTo).toHaveBeenCalledTimes(1);
    });

    it('does not fly when only the year, the filter or the callback changes', () => {
      const { map, update } = renderMap({ selection: selection('b1') });
      map.emit('load');
      map.easeTo.mockClear();
      update({ year: 2018 });
      update({ storefrontOnly: true });
      update({ onSelect: vi.fn() });
      expect(map.easeTo).not.toHaveBeenCalled();
    });

    it('keeps a closer zoom instead of zooming out', () => {
      const { map, update } = renderMap();
      map.emit('load');
      map.zoom = 18.25;
      update({ selection: selection('b1') });
      expect(map.easeTo).toHaveBeenCalledWith(expect.objectContaining({ zoom: 18.25 }));
    });

    it('leaves room for the bottom sheet on a narrow screen', () => {
      vi.stubGlobal('innerWidth', 390);
      vi.stubGlobal('innerHeight', 800);
      const { map, update } = renderMap();
      map.emit('load');
      update({ selection: selection('b1') });
      expect(paddingOfCall(map, 0)).toEqual({ top: 0, left: 0, right: 0, bottom: 360 });
    });

    it('zeroes the side the previous selection used when the screen crosses 640 px between two selections', () => {
      const { map, update } = renderMap();
      map.emit('load');

      // Phone in portrait: a bottom sheet.
      vi.stubGlobal('innerWidth', 390);
      vi.stubGlobal('innerHeight', 844);
      update({ selection: selection('b1') });
      expect(paddingOfCall(map, 0)).toEqual({ top: 0, left: 0, right: 0, bottom: 380 });

      // Rotated to landscape: wide layout with a right panel. The old bottom padding must be cleared.
      vi.stubGlobal('innerWidth', 844);
      vi.stubGlobal('innerHeight', 390);
      update({ selection: selection('b2') });
      expect(paddingOfCall(map, 1)).toEqual({ top: 0, left: 0, bottom: 0, right: 360 });

      // And back: the old right padding must be cleared.
      vi.stubGlobal('innerWidth', 390);
      vi.stubGlobal('innerHeight', 844);
      update({ selection: selection('b3') });
      expect(paddingOfCall(map, 2)).toEqual({ top: 0, left: 0, right: 0, bottom: 380 });
    });

    it('does not move when the selection is cleared', () => {
      const { map, update } = renderMap({ selection: selection('b1') });
      map.emit('load');
      map.easeTo.mockClear();
      update({ selection: null });
      expect(map.easeTo).not.toHaveBeenCalled();
    });

    it('flies again to a building picked after the selection was cleared, even the same one', () => {
      const { map, update } = renderMap();
      map.emit('load');
      update({ selection: selection('b1') });
      update({ selection: null });
      update({ selection: selection('b1') });
      expect(map.easeTo).toHaveBeenCalledTimes(2);
    });

    it('does not move before the style has loaded, and moves to a selection that is waiting when it has', () => {
      const { map, update } = renderMap();
      update({ selection: selection('b1', -122.41, 37.76) });
      expect(map.easeTo).not.toHaveBeenCalled();
      map.emit('load');
      expect(map.easeTo).toHaveBeenCalledTimes(1);
      expect(map.easeTo).toHaveBeenCalledWith(expect.objectContaining({ center: [-122.41, 37.76] }));
    });

    it('does not move at load when there is no selection', () => {
      const { map } = renderMap();
      map.emit('load');
      expect(map.easeTo).not.toHaveBeenCalled();
    });
  });

  describe('focus bounds', () => {
    const missionBbox: [number, number, number, number] = [-122.43, 37.74, -122.39, 37.77];
    const sunsetBbox: [number, number, number, number] = [-122.51, 37.74, -122.46, 37.77];

    it('leaves the opening fit alone when there are no focus bounds, before and after the style loads', () => {
      const { map } = renderMap();
      map.emit('load');
      expect(map.fitBounds).not.toHaveBeenCalled();
      const withNull = renderMap({ focusBounds: null });
      withNull.map.emit('load');
      expect(withNull.map.fitBounds).not.toHaveBeenCalled();
    });

    it('fits the map to the bbox with 60 px of padding when focus bounds appear', () => {
      const { map, update } = renderMap();
      map.emit('load');
      update({ focusBounds: { bbox: missionBbox, nonce: 1 } });
      expect(map.fitBounds).toHaveBeenCalledTimes(1);
      expect(map.fitBounds).toHaveBeenCalledWith(missionBbox, { padding: 60 });
    });

    it('fits again whenever the nonce changes, even for the same bbox, and for each new bbox', () => {
      const { map, update } = renderMap();
      map.emit('load');
      update({ focusBounds: { bbox: missionBbox, nonce: 1 } });
      update({ focusBounds: { bbox: missionBbox, nonce: 2 } });
      update({ focusBounds: { bbox: sunsetBbox, nonce: 3 } });
      expect(map.fitBounds.mock.calls).toEqual([
        [missionBbox, { padding: 60 }],
        [missionBbox, { padding: 60 }],
        [sunsetBbox, { padding: 60 }],
      ]);
    });

    it('does not fit again for the same nonce, whatever else changes', () => {
      const { map, update } = renderMap();
      map.emit('load');
      update({ focusBounds: { bbox: missionBbox, nonce: 1 } });
      update({ year: 2021 });
      update({ storefrontOnly: true });
      update({ selection: selection('b1') });
      update({ focusBounds: { bbox: missionBbox, nonce: 1 } });
      expect(map.fitBounds).toHaveBeenCalledTimes(1);
    });

    it('does not fit when the focus bounds are cleared', () => {
      const { map, update } = renderMap();
      map.emit('load');
      update({ focusBounds: { bbox: missionBbox, nonce: 1 } });
      update({ focusBounds: null });
      expect(map.fitBounds).toHaveBeenCalledTimes(1);
    });

    it('fits to bounds asked for before the style has loaded, as the camera needs no style', () => {
      const { map, update } = renderMap();
      update({ focusBounds: { bbox: missionBbox, nonce: 1 } });
      expect(map.fitBounds).toHaveBeenCalledWith(missionBbox, { padding: 60 });
    });

    it('moves nothing else: no selection flight', () => {
      const { map, update } = renderMap();
      map.emit('load');
      update({ focusBounds: { bbox: missionBbox, nonce: 1 } });
      expect(map.easeTo).not.toHaveBeenCalled();
    });
  });

  describe('when the buildings tiles fail to load', () => {
    const failure = (sourceId?: string) => ({ error: new Error('Failed to fetch'), ...(sourceId ? { sourceId } : {}) });
    const emitError = (map: ReturnType<typeof lastMap>, sourceId?: string) =>
      act(() => map.emit('error', null, failure(sourceId)));
    const emitSourceData = (map: ReturnType<typeof lastMap>, sourceId: string, loaded: boolean) =>
      act(() => {
        map.sourceLoaded = loaded;
        map.emit('sourcedata', null, { sourceId, isSourceLoaded: loaded });
      });

    it('shows nothing while the tiles are fine', () => {
      const { map } = renderMap();
      map.emit('load');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('says the buildings map could not be loaded, with a Reload button, when the buildings source reports an error', () => {
      const { map } = renderMap();
      map.emit('load');
      emitError(map, 'buildings');
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent('Could not load the buildings map.');
      expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
    });

    it('shows it for an error that arrives before the style has loaded, since the source may be what failed', () => {
      const { map } = renderMap();
      emitError(map, 'buildings');
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });

    it('reloads the page when Reload is pressed', () => {
      const reload = vi.fn();
      vi.stubGlobal('location', { ...window.location, reload });
      const { map } = renderMap();
      map.emit('load');
      emitError(map, 'buildings');
      fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
      expect(reload).toHaveBeenCalledTimes(1);
    });

    it('stays silent for errors of other sources, such as the basemap or the coverage outline, and for errors of none', () => {
      const { map } = renderMap();
      map.emit('load');
      emitError(map, 'openmaptiles');
      emitError(map, 'coverage');
      emitError(map);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('listens on the map, not on a layer', () => {
      const { map } = renderMap();
      expect(map.handlers.filter(({ type }) => type === 'error')).toEqual([
        { type: 'error', layer: null, handler: expect.any(Function) },
      ]);
    });

    it('goes away again when the buildings source later finishes loading', () => {
      const { map } = renderMap();
      map.emit('load');
      emitError(map, 'buildings');
      emitSourceData(map, 'buildings', true);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(map.isSourceLoaded).toHaveBeenCalledWith('buildings');
    });

    it('stays while the buildings source is still loading, and for the data of other sources', () => {
      const { map } = renderMap();
      map.emit('load');
      emitError(map, 'buildings');
      emitSourceData(map, 'buildings', false);
      expect(screen.getByRole('alert')).toBeInTheDocument();
      emitSourceData(map, 'openmaptiles', true);
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });

    it('comes back when the buildings source fails again after it had recovered', () => {
      const { map } = renderMap();
      map.emit('load');
      emitError(map, 'buildings');
      emitSourceData(map, 'buildings', true);
      emitError(map, 'buildings');
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });

    it('does not touch the map or the layers: the notice is a sibling of the map element', () => {
      const { map, container } = renderMap();
      map.emit('load');
      emitError(map, 'buildings');
      const alert = screen.getByRole('alert');
      expect(container.querySelector('.map')?.contains(alert)).toBe(false);
      expect(alert).toHaveClass('map-error');
      expect(mocks.MockMap.instances).toHaveLength(1);
      expect(map.remove).not.toHaveBeenCalled();
    });
  });

  it('shows a pointer cursor over buildings only', () => {
    const { map } = renderMap();
    map.emit('load');
    map.emit('mouseenter', 'buildings-fill');
    expect(map.canvas.style.cursor).toBe('pointer');
    map.emit('mouseleave', 'buildings-fill');
    expect(map.canvas.style.cursor).toBe('');
  });

  describe('places', () => {
    const placesMeta: Meta = {
      ...meta,
      places: {
        file: 'places.json',
        count: 3,
        min_confidence: 0.6,
        groups: ['Food & Drink', 'Shopping', 'Arts & Sights', 'Parks & Recreation', 'Everything else'],
      },
    };
    const rows: PlaceRow[] = [
      [-122.42, 37.76, 0, 'Cafe', 'Cafe', '1 A St', null, null],
      [-122.41, 37.77, 1, 'Shop', null, null, null, null],
      [-122.4, 37.75, 0, 'Bar', null, null, null, null],
    ];
    /** A place as the parent reports it after a click: the row index and the row's own coordinates. */
    const placeAt = (i: number) => ({ i, cx: rows[i]![0], cy: rows[i]![1] });
    const placeLayerIds = ['places-clusters', 'places-cluster-count', 'places-dots', 'places-selected'];
    const buildingLayerIds = ['coverage-outline', 'buildings-fill', 'buildings-hover', 'buildings-outline-casing', 'buildings-outline'];
    const placesProp = (overrides: Partial<NonNullable<Props['places']>> = {}) => ({ rows, group: null, visible: true, ...overrides });
    /** A map with places, its style loaded. */
    const loaded = (props: Partial<Props> = {}) => {
      const onSelectPlace = vi.fn();
      const view = renderMap({ meta: placesMeta, places: placesProp(), onSelectPlace, ...props });
      view.map.emit('load');
      return { ...view, onSelectPlace };
    };
    const addedIds = (map: ReturnType<typeof lastMap>) => map.addLayer.mock.calls.map(([layer]) => (layer as { id: string }).id);
    /** A dot as the map reports it: the row index and group, and the point. */
    const dot = (i: number, coordinates: [number, number] = [rows[i]![0], rows[i]![1]]) => ({
      properties: { i, g: rows[i]![2] },
      geometry: { type: 'Point', coordinates },
    });
    const cluster = (clusterId: number, coordinates: [number, number]) => ({
      properties: { cluster: true, cluster_id: clusterId, point_count: 12, point_count_abbreviated: '12' },
      geometry: { type: 'Point', coordinates },
    });
    const click = (map: ReturnType<typeof lastMap>) => map.emit('click', null, { point: { x: 10, y: 20 } });
    /** Lets a promise the click started finish. */
    const flush = () => act(async () => {});

    describe('the source and the layers', () => {
      it('adds a clustered GeoJSON source of every place, and the four layers, after the building layers', () => {
        const { map } = renderMap({ meta: placesMeta, places: placesProp() });
        map.emit('load');
        expect(map.addSource).toHaveBeenLastCalledWith('places', placesSourceSpec(placeFeatures(rows, null)));
        expect(addedIds(map)).toEqual([...buildingLayerIds, ...placeLayerIds]);
        expect(map.addSource).toHaveBeenCalledTimes(3);
      });

      it('puts them on top of the style, with no position, even though the building layers go before the first label', () => {
        const { map } = renderMap({ meta: placesMeta, places: placesProp() });
        map.styleLayers = [
          { id: 'background', type: 'background' },
          { id: 'park-name', type: 'symbol' },
          { id: 'street-name', type: 'symbol' },
        ];
        map.emit('load');
        for (const [layer, beforeId] of map.addLayer.mock.calls) {
          const id = (layer as { id: string }).id;
          expect(beforeId, id).toBe(placeLayerIds.includes(id) ? undefined : 'park-name');
        }
        expect(map.styleLayers.map((layer) => layer.id as string).slice(-4)).toEqual(placeLayerIds);
        expect(map.styleLayers.map((layer) => layer.id as string).slice(-6, -4)).toEqual(['park-name', 'street-name']);
      });

      it('adds the source before its layers, and the layers read it', () => {
        const { map } = renderMap({ meta: placesMeta, places: placesProp() });
        map.emit('load');
        const sourceOrder = map.addSource.mock.invocationCallOrder[2]!;
        for (const id of placeLayerIds) {
          expect(layerCall(map, id), id).toMatchObject({ source: 'places' });
        }
        expect(sourceOrder).toBeLessThan(map.addLayer.mock.invocationCallOrder[buildingLayerIds.length]!);
      });

      it('adds only the places of a group when it starts on one', () => {
        const { map } = renderMap({ meta: placesMeta, places: placesProp({ group: 1 }) });
        map.emit('load');
        expect(map.addSource).toHaveBeenLastCalledWith('places', placesSourceSpec(placeFeatures(rows, 1)));
      });

      it('adds neither a source nor a layer when meta.places is absent, even if rows are given', () => {
        const { map } = renderMap({ places: placesProp() });
        map.emit('load');
        expect(map.addSource).toHaveBeenCalledTimes(2);
        expect(addedIds(map)).toEqual(buildingLayerIds);
      });

      it('adds neither when the rows are null, and adds nothing when they come and meta.places is absent', () => {
        const withMeta = renderMap({ meta: placesMeta, places: placesProp({ rows: null }) });
        withMeta.map.emit('load');
        expect(withMeta.map.addSource).toHaveBeenCalledTimes(2);
        expect(addedIds(withMeta.map)).toEqual(buildingLayerIds);

        const without = renderMap({ places: placesProp({ rows: null }) });
        without.map.emit('load');
        without.update({ places: placesProp() });
        expect(without.map.addSource).toHaveBeenCalledTimes(2);
        expect(addedIds(without.map)).toEqual(buildingLayerIds);
      });

      it('adds them once the rows arrive after the style has loaded, and only once', () => {
        const { map, update } = renderMap({ meta: placesMeta, places: placesProp({ rows: null }) });
        map.emit('load');
        update({ places: placesProp() });
        expect(map.addSource).toHaveBeenLastCalledWith('places', placesSourceSpec(placeFeatures(rows, null)));
        expect(addedIds(map)).toEqual([...buildingLayerIds, ...placeLayerIds]);
        update({ places: placesProp() });
        update({ places: placesProp({ group: 0 }) });
        expect(map.addSource).toHaveBeenCalledTimes(3);
        expect(map.addLayer).toHaveBeenCalledTimes(buildingLayerIds.length + placeLayerIds.length);
      });

      it('adds them at load when the rows arrived before the style did', () => {
        const { map, update } = renderMap({ meta: placesMeta, places: placesProp({ rows: null }) });
        update({ places: placesProp() });
        expect(map.addSource).not.toHaveBeenCalled();
        map.emit('load');
        expect(addedIds(map)).toEqual([...buildingLayerIds, ...placeLayerIds]);
      });

      it('uses the group of the last render when the style loads after a group was chosen', () => {
        const { map, update } = renderMap({ meta: placesMeta, places: placesProp() });
        update({ places: placesProp({ group: 3 }) });
        map.emit('load');
        expect(map.addSource).toHaveBeenLastCalledWith('places', placesSourceSpec(placeFeatures(rows, 3)));
      });

      it('makes the places of a new map when the map is made again', () => {
        const { update, map } = renderMap({ meta: placesMeta, places: placesProp() });
        map.emit('load');
        update({ meta: { ...placesMeta, tiles: { ...placesMeta.tiles, file: 'other.pmtiles' } } });
        const next = lastMap();
        expect(next).not.toBe(map);
        next.emit('load');
        expect(addedIds(next)).toEqual([...buildingLayerIds, ...placeLayerIds]);
      });

      it('leaves the tile failure notice to the buildings: an error of the places source says nothing', () => {
        const { map } = renderMap({ meta: placesMeta, places: placesProp() });
        map.emit('load');
        act(() => map.emit('error', null, { error: new Error('x'), sourceId: 'places' }));
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      });
    });

    describe('the group', () => {
      it('swaps the data of the source for the places of the new group, and adds no layer or source again', () => {
        const { map, update } = renderMap({ meta: placesMeta, places: placesProp() });
        map.emit('load');
        const layersBefore = map.addLayer.mock.calls.length;
        update({ places: placesProp({ group: 0 }) });
        const source = map.sources.places!;
        expect(source.setData).toHaveBeenCalledTimes(1);
        expect(source.setData).toHaveBeenLastCalledWith(placeFeatures(rows, 0));
        expect(source.setData.mock.calls[0]?.[0].features.map((feature: { properties: { i: number } }) => feature.properties.i)).toEqual([0, 2]);
        expect(map.addLayer).toHaveBeenCalledTimes(layersBefore);
        expect(map.addSource).toHaveBeenCalledTimes(3);
        expect(map.removeSource).not.toHaveBeenCalled();
      });

      it('swaps back to every place for All, and shows nothing for a group with no places, with no error', () => {
        const { map, update } = renderMap({ meta: placesMeta, places: placesProp({ group: 1 }) });
        map.emit('load');
        update({ places: placesProp({ group: 2 }) });
        expect(map.sources.places!.setData).toHaveBeenLastCalledWith(placeFeatures(rows, 2));
        expect(placeFeatures(rows, 2).features).toEqual([]);
        update({ places: placesProp({ group: null }) });
        expect(map.sources.places!.setData).toHaveBeenLastCalledWith(placeFeatures(rows, null));
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      });

      it('does not set the data again when something else changes', () => {
        const { map, update } = renderMap({ meta: placesMeta, places: placesProp() });
        map.emit('load');
        update({ year: 2018 });
        update({ storefrontOnly: true });
        update({ selection: selection('b1') });
        update({ places: placesProp() });
        expect(map.sources.places!.setData).not.toHaveBeenCalled();
      });

      it('never touches the places for a year or storefront change', () => {
        const { map, update } = renderMap({ meta: placesMeta, places: placesProp() });
        map.emit('load');
        update({ year: 2016 });
        expect(map.setPaintProperty.mock.calls.every(([id]) => id === 'buildings-fill')).toBe(true);
        expect(map.setFilter.mock.calls.every(([id]) => !String(id).startsWith('places'))).toBe(true);
      });
    });

    describe('switching the places off', () => {
      it('hides the four layers, and shows them again, without touching the data', () => {
        const { map, update } = renderMap({ meta: placesMeta, places: placesProp() });
        map.emit('load');
        expect(map.setLayoutProperty).not.toHaveBeenCalled();
        update({ places: placesProp({ visible: false }) });
        expect(map.setLayoutProperty.mock.calls).toEqual(placeLayerIds.map((id) => [id, 'visibility', 'none']));
        map.setLayoutProperty.mockClear();
        update({ places: placesProp({ visible: true }) });
        expect(map.setLayoutProperty.mock.calls).toEqual(placeLayerIds.map((id) => [id, 'visibility', 'visible']));
        expect(map.sources.places!.setData).not.toHaveBeenCalled();
        expect(map.addSource).toHaveBeenCalledTimes(3);
      });

      it('adds the layers hidden when they start switched off', () => {
        const { map } = renderMap({ meta: placesMeta, places: placesProp({ visible: false }) });
        map.emit('load');
        for (const id of placeLayerIds) expect(layerCall(map, id), id).toMatchObject({ layout: { visibility: 'none' } });
      });

      it('hides layers that arrive while the places are off, and shows them when switched on', () => {
        const { map, update } = renderMap({ meta: placesMeta, places: placesProp({ rows: null, visible: false }) });
        map.emit('load');
        update({ places: placesProp({ visible: false }) });
        for (const id of placeLayerIds) expect(layerCall(map, id), id).toMatchObject({ layout: { visibility: 'none' } });
        update({ places: placesProp({ visible: true }) });
        expect(map.setLayoutProperty).toHaveBeenLastCalledWith('places-selected', 'visibility', 'visible');
      });

      it('does not touch layers that do not exist: no layout change before the places are added', () => {
        const { map, update } = renderMap({ meta: placesMeta, places: placesProp({ rows: null }) });
        map.emit('load');
        update({ places: placesProp({ rows: null, visible: false }) });
        expect(map.setLayoutProperty).not.toHaveBeenCalled();
      });
    });

    describe('the selected place', () => {
      it('starts with the ring on no place', () => {
        const { map } = renderMap({ meta: placesMeta, places: placesProp() });
        map.emit('load');
        expect(layerCall(map, 'places-selected')).toMatchObject({ filter: selectedPlaceFilter(null) });
      });

      it('starts with the ring on the selected place when there is one', () => {
        const { map } = renderMap({ meta: placesMeta, places: placesProp(), selectedPlace: placeAt(2) });
        map.emit('load');
        expect(layerCall(map, 'places-selected')).toMatchObject({ filter: selectedPlaceFilter(2) });
      });

      it('moves the ring to the place that is selected, and off it when it is cleared', () => {
        const { map, update } = renderMap({ meta: placesMeta, places: placesProp() });
        map.emit('load');
        update({ selectedPlace: placeAt(1) });
        expect(map.setFilter).toHaveBeenLastCalledWith('places-selected', selectedPlaceFilter(1));
        update({ selectedPlace: placeAt(2) });
        expect(map.setFilter).toHaveBeenLastCalledWith('places-selected', selectedPlaceFilter(2));
        update({ selectedPlace: null });
        expect(map.setFilter).toHaveBeenLastCalledWith('places-selected', selectedPlaceFilter(null));
      });

      it('keeps the ring on the same row when the group changes: the index is that of the whole list', () => {
        const { map, update } = renderMap({ meta: placesMeta, places: placesProp(), selectedPlace: placeAt(2) });
        map.emit('load');
        map.setFilter.mockClear();
        update({ places: placesProp({ group: 0 }) });
        expect(map.setFilter).not.toHaveBeenCalled();
      });

      it('sets nothing on a map that has no places', () => {
        const { map, update } = renderMap({ meta: placesMeta, places: placesProp({ rows: null }) });
        map.emit('load');
        update({ selectedPlace: placeAt(1) });
        expect(map.setFilter).not.toHaveBeenCalled();
      });

      it('rings a selected place whose layers are added later', () => {
        const { map, update } = renderMap({ meta: placesMeta, places: placesProp({ rows: null }), selectedPlace: placeAt(1) });
        map.emit('load');
        update({ places: placesProp() });
        expect(layerCall(map, 'places-selected')).toMatchObject({ filter: selectedPlaceFilter(1) });
      });
    });

    describe('the camera for a selected place', () => {
      it('eases to the place, zooming in to 16.5 and leaving room for the right-hand card, as for a building', () => {
        vi.stubGlobal('innerWidth', 1280);
        vi.stubGlobal('innerHeight', 800);
        const { map, update } = loaded();
        update({ selectedPlace: placeAt(1) });
        expect(map.easeTo).toHaveBeenCalledTimes(1);
        expect(map.easeTo).toHaveBeenCalledWith({
          center: [-122.41, 37.77],
          zoom: 16.5,
          duration: 500,
          padding: { top: 0, left: 0, bottom: 0, right: 360 },
        });
      });

      it('keeps a closer zoom instead of zooming out', () => {
        const { map, update } = loaded();
        map.zoom = 18.25;
        update({ selectedPlace: placeAt(1) });
        expect(map.easeTo).toHaveBeenCalledWith(expect.objectContaining({ zoom: 18.25 }));
      });

      it('flies for a click once the parent has made the clicked place the selection', () => {
        const { map, onSelectPlace, update } = loaded();
        map.placeResult = [dot(2)];
        click(map);
        expect(map.easeTo).not.toHaveBeenCalled();
        update({ selectedPlace: onSelectPlace.mock.calls[0]?.[0] });
        expect(map.easeTo).toHaveBeenCalledTimes(1);
        expect(map.easeTo).toHaveBeenCalledWith(expect.objectContaining({ center: [-122.4, 37.75] }));
      });

      it('flies again when the selection moves to another place', () => {
        const { map, update } = loaded();
        update({ selectedPlace: placeAt(1) });
        update({ selectedPlace: placeAt(2) });
        expect(map.easeTo).toHaveBeenCalledTimes(2);
        expect(map.easeTo).toHaveBeenLastCalledWith(expect.objectContaining({ center: [-122.4, 37.75] }));
      });

      it('does not fly again when the same place is set once more, or when only the group or the callback changes', () => {
        const { map, update } = loaded();
        update({ selectedPlace: placeAt(1) });
        update({ selectedPlace: { ...placeAt(1), cx: -122.5 } });
        update({ places: placesProp({ group: 1 }) });
        update({ onSelectPlace: vi.fn() });
        update({ selectedPlace: placeAt(1) });
        expect(map.easeTo).toHaveBeenCalledTimes(1);
      });

      it('does not fly again when the selection steps to another place at the same point: the ring moves, the camera stays', () => {
        const { map, update } = loaded();
        update({ selectedPlace: placeAt(1) });
        expect(map.easeTo).toHaveBeenCalledTimes(1);
        // The details card steps through the places of one spot: another row, the very same point.
        const sameSpot = (i: number) => ({ i, cx: rows[1]![0], cy: rows[1]![1] });
        update({ selectedPlace: sameSpot(2) });
        update({ selectedPlace: sameSpot(0) });
        update({ selectedPlace: sameSpot(1) });
        expect(map.easeTo).toHaveBeenCalledTimes(1);
        expect(map.setFilter).toHaveBeenLastCalledWith('places-selected', selectedPlaceFilter(1));
        update({ selectedPlace: sameSpot(2) });
        expect(map.setFilter).toHaveBeenLastCalledWith('places-selected', selectedPlaceFilter(2));
        expect(map.easeTo).toHaveBeenCalledTimes(1);
      });

      it('flies to another spot after stepping, and again to the first spot when it is chosen once more', () => {
        const { map, update } = loaded();
        update({ selectedPlace: placeAt(1) });
        update({ selectedPlace: { i: 2, cx: rows[1]![0], cy: rows[1]![1] } });
        update({ selectedPlace: placeAt(0) });
        expect(map.easeTo).toHaveBeenCalledTimes(2);
        expect(map.easeTo).toHaveBeenLastCalledWith(expect.objectContaining({ center: [-122.42, 37.76] }));
        update({ selectedPlace: placeAt(1) });
        expect(map.easeTo).toHaveBeenCalledTimes(3);
        expect(map.easeTo).toHaveBeenLastCalledWith(expect.objectContaining({ center: [-122.41, 37.77] }));
      });

      it('does not move when the selection is cleared', () => {
        const { map, update } = loaded({ selectedPlace: placeAt(1) });
        map.easeTo.mockClear();
        update({ selectedPlace: null });
        expect(map.easeTo).not.toHaveBeenCalled();
      });

      it('flies again to a place picked after the selection was cleared, even the same one', () => {
        const { map, update } = loaded();
        update({ selectedPlace: placeAt(1) });
        update({ selectedPlace: null });
        update({ selectedPlace: placeAt(1) });
        expect(map.easeTo).toHaveBeenCalledTimes(2);
      });

      it('does not fly to a building that is deselected because a place was picked', () => {
        const { map, update } = loaded({ selection: selection('b1') });
        map.easeTo.mockClear();
        update({ selection: null, selectedPlace: placeAt(1) });
        expect(map.easeTo).toHaveBeenCalledTimes(1);
        expect(map.easeTo).toHaveBeenCalledWith(expect.objectContaining({ center: [-122.41, 37.77] }));
      });

      it('does not move before the style has loaded, and moves to a place that is waiting when it has', () => {
        const { map, update } = renderMap({ meta: placesMeta, places: placesProp(), onSelectPlace: vi.fn() });
        update({ selectedPlace: placeAt(1) });
        expect(map.easeTo).not.toHaveBeenCalled();
        map.emit('load');
        expect(map.easeTo).toHaveBeenCalledTimes(1);
        expect(map.easeTo).toHaveBeenCalledWith(expect.objectContaining({ center: [-122.41, 37.77] }));
      });

      it('counts the flight made at load: a step to another place at that point does not fly again', () => {
        const { map, update } = renderMap({ meta: placesMeta, places: placesProp(), onSelectPlace: vi.fn() });
        update({ selectedPlace: placeAt(1) });
        map.emit('load');
        expect(map.easeTo).toHaveBeenCalledTimes(1);
        update({ selectedPlace: { i: 2, cx: rows[1]![0], cy: rows[1]![1] } });
        expect(map.easeTo).toHaveBeenCalledTimes(1);
      });

      it('does not move at load when there is no place selected', () => {
        const { map } = loaded();
        expect(map.easeTo).not.toHaveBeenCalled();
      });
    });

    describe('the building hover under a place', () => {
      const hoverCalls = (map: ReturnType<typeof lastMap>) => map.setFilter.mock.calls.filter(([layer]) => layer === 'buildings-hover');
      const hoverBuilding = (map: ReturnType<typeof lastMap>, id: string, point = { x: 5, y: 6 }) =>
        map.emit('mousemove', 'buildings-fill', { point, features: [{ properties: { id } }] });

      it.each([['places-dots'], ['places-clusters']])('does not outline the building under the pointer while it is over %s', (layer) => {
        const { map } = loaded();
        map.emit('mouseenter', layer);
        hoverBuilding(map, 'b1');
        expect(hoverCalls(map).map(([, filter]) => filter)).not.toContainEqual(idFilter('b1'));
      });

      it.each([['places-dots'], ['places-clusters']])('clears the outline of a building when the pointer moves onto %s', (layer) => {
        const { map } = loaded();
        hoverBuilding(map, 'b1');
        expect(map.setFilter).toHaveBeenLastCalledWith('buildings-hover', idFilter('b1'));
        map.emit('mouseenter', layer);
        expect(map.setFilter).toHaveBeenLastCalledWith('buildings-hover', idFilter(null));
      });

      it('outlines the building again at the next move after the pointer leaves the dot', () => {
        const { map } = loaded();
        map.emit('mouseenter', 'places-dots');
        hoverBuilding(map, 'b1');
        map.emit('mouseleave', 'places-dots');
        hoverBuilding(map, 'b1');
        expect(map.setFilter).toHaveBeenLastCalledWith('buildings-hover', idFilter('b1'));
      });

      it('keeps the outline off while the pointer is still over the other of a dot and a cluster', () => {
        const { map } = loaded();
        map.emit('mouseenter', 'places-dots');
        map.emit('mouseenter', 'places-clusters');
        // Leaving the dot: the query at the leave point still finds the cluster.
        map.placeResult = [cluster(7, [-122.41, 37.77])];
        map.emit('mouseleave', 'places-dots', { point: { x: 5, y: 6 } });
        hoverBuilding(map, 'b1');
        expect(hoverCalls(map).map(([, filter]) => filter)).not.toContainEqual(idFilter('b1'));
      });

      it('does not hide the pointer cursor, which belongs to the dot', () => {
        const { map } = loaded();
        map.emit('mouseenter', 'places-dots');
        hoverBuilding(map, 'b1');
        expect(map.canvas.style.cursor).toBe('pointer');
      });

      it('leaves the hover line alone before the style has loaded', () => {
        const { map } = renderMap({ meta: placesMeta, places: placesProp(), onSelectPlace: vi.fn() });
        map.emit('mouseenter', 'places-dots');
        expect(map.setFilter).not.toHaveBeenCalled();
      });
    });

    describe('after the camera moves under a still pointer, over a place', () => {
      const overDot = (map: ReturnType<typeof lastMap>, point = { x: 5, y: 6 }) => {
        map.emit('mousemove', 'places-dots', { point });
        map.emit('mouseenter', 'places-dots', { point });
      };

      it('asks for the places layers at the pointer, as a click does', () => {
        const { map } = loaded();
        overDot(map);
        map.emit('moveend');
        expect(map.queryRenderedFeatures).toHaveBeenCalledWith({ x: 5, y: 6 }, { layers: ['places-dots', 'places-clusters'] });
      });

      it('takes the pointer cursor away when a cluster click has zoomed the dot away from under the pointer', () => {
        const { map } = loaded();
        map.emit('mousemove', 'places-clusters', { point: { x: 5, y: 6 } });
        map.emit('mouseenter', 'places-clusters');
        expect(map.canvas.style.cursor).toBe('pointer');
        map.placeResult = [];
        map.emit('moveend');
        expect(map.canvas.style.cursor).toBe('');
      });

      it('keeps the pointer cursor, and leaves a later leave to take it away, while a place is still under the pointer', () => {
        const { map } = loaded();
        overDot(map);
        map.placeResult = [dot(1)];
        map.emit('moveend');
        expect(map.canvas.style.cursor).toBe('pointer');
        map.placeResult = [];
        map.emit('mouseleave', 'places-dots', { point: { x: 5, y: 6 } });
        expect(map.canvas.style.cursor).toBe('');
      });

      it('shows the pointer cursor when a place has moved under the pointer', () => {
        const { map } = loaded();
        map.emit('mousemove', 'places-dots', { point: { x: 5, y: 6 } });
        expect(map.canvas.style.cursor).toBe('');
        map.placeResult = [dot(1)];
        map.emit('moveend');
        expect(map.canvas.style.cursor).toBe('pointer');
      });

      // MapLibre fires a layer's mouseenter and mouseleave from its own flag, set only at a mouse move. A dot that slides
      // under a resting pointer (a wheel zoom) is found by `moveend` first, and its enter comes at the next nudge.
      it('is not over a place after a dot that slid under the pointer is entered and then left', () => {
        const { map } = loaded();
        const point = { x: 5, y: 6 };
        map.emit('mousemove', 'buildings-fill', { point, features: [{ properties: { id: 'b1' } }] });
        map.emit('mouseenter', 'buildings-fill');
        map.queryResult = [{ properties: { id: 'b1' } }];
        map.placeResult = [dot(1)];
        map.emit('moveend');
        expect(map.canvas.style.cursor).toBe('pointer');
        map.emit('mouseenter', 'places-dots', { point });
        // The pointer leaves the dot and the building for bare ground.
        map.queryResult = [];
        map.placeResult = [];
        map.emit('mouseleave', 'buildings-fill', { point });
        map.emit('mouseleave', 'places-dots', { point });
        expect(map.canvas.style.cursor).toBe('');
        // The building outline is not held off any more: the next building under the pointer is outlined.
        map.emit('mousemove', 'buildings-fill', { point: { x: 9, y: 9 }, features: [{ properties: { id: 'b2' } }] });
        expect(map.setFilter).toHaveBeenLastCalledWith('buildings-hover', idFilter('b2'));
      });

      it('asks the places layers at the leave point, and stays over a place that is still there', () => {
        const { map } = loaded();
        const point = { x: 5, y: 6 };
        map.emit('mouseenter', 'places-dots', { point });
        map.emit('mouseenter', 'places-clusters', { point });
        map.queryRenderedFeatures.mockClear();
        map.placeResult = [cluster(7, [-122.41, 37.77])];
        map.emit('mouseleave', 'places-dots', { point });
        expect(map.queryRenderedFeatures).toHaveBeenCalledWith(point, { layers: ['places-dots', 'places-clusters'] });
        expect(map.canvas.style.cursor).toBe('pointer');
        map.placeResult = [];
        map.emit('mouseleave', 'places-clusters', { point });
        expect(map.canvas.style.cursor).toBe('');
      });

      it('is not over a place after leaving while the places are switched off: the layers are not asked', () => {
        const { map, update } = loaded();
        map.emit('mouseenter', 'places-dots', { point: { x: 5, y: 6 } });
        update({ places: placesProp({ visible: false }) });
        map.queryRenderedFeatures.mockClear();
        map.placeResult = [dot(1)];
        map.emit('mouseleave', 'places-dots', { point: { x: 5, y: 6 } });
        expect(map.queryRenderedFeatures).not.toHaveBeenCalled();
        expect(map.canvas.style.cursor).toBe('');
      });

      it('does not count the layer events of a place that has gone: a later enter and leave is a plain pair', () => {
        const { map } = loaded();
        overDot(map);
        map.placeResult = [];
        map.emit('moveend');
        map.emit('mouseenter', 'places-dots');
        map.emit('mouseleave', 'places-dots');
        expect(map.canvas.style.cursor).toBe('');
      });

      it('keeps the pointer cursor of the building that is under the pointer when the place is gone', () => {
        const { map } = loaded();
        map.emit('mousemove', 'buildings-fill', { point: { x: 5, y: 6 }, features: [{ properties: { id: 'b1' } }] });
        map.emit('mouseenter', 'buildings-fill');
        map.emit('mouseenter', 'places-dots');
        map.queryResult = [{ properties: { id: 'b1' } }];
        map.placeResult = [];
        map.emit('moveend');
        expect(map.canvas.style.cursor).toBe('pointer');
      });

      it('outlines no building while a place is under the pointer, and the building once it is gone', () => {
        const { map } = loaded();
        map.emit('mousemove', 'buildings-fill', { point: { x: 5, y: 6 }, features: [{ properties: { id: 'b1' } }] });
        map.emit('mouseenter', 'places-dots');
        map.queryResult = [{ properties: { id: 'b2' } }];
        map.placeResult = [dot(1)];
        map.emit('moveend');
        expect(map.setFilter).toHaveBeenLastCalledWith('buildings-hover', idFilter(null));
        map.placeResult = [];
        map.emit('moveend');
        expect(map.setFilter).toHaveBeenLastCalledWith('buildings-hover', idFilter('b2'));
      });

      it('ignores a feature that is not a place of the rows, as a click does', () => {
        const { map } = loaded();
        overDot(map);
        map.placeResult = [{ properties: { i: 99, g: 0 }, geometry: { type: 'Point', coordinates: [0, 0] } }];
        map.emit('moveend');
        expect(map.canvas.style.cursor).toBe('');
      });

      it('asks for no place while the places are switched off, or have not arrived: the layers are not there to be asked', () => {
        const { map } = loaded({ places: placesProp({ visible: false }) });
        overDot(map);
        map.placeResult = [dot(1)];
        map.emit('moveend');
        expect(map.queryRenderedFeatures.mock.calls.map(([, options]) => (options as { layers: string[] }).layers)).toEqual([['buildings-fill']]);
        expect(map.canvas.style.cursor).toBe('');
      });

      it('forgets the pointer when it leaves the dot and is over no building', () => {
        const { map } = loaded();
        overDot(map);
        map.emit('mouseleave', 'places-dots');
        map.queryRenderedFeatures.mockClear();
        map.placeResult = [dot(1)];
        map.emit('moveend');
        expect(map.queryRenderedFeatures).not.toHaveBeenCalled();
        expect(map.canvas.style.cursor).toBe('');
      });

      it('keeps the pointer when it leaves the dot but is still over a building', () => {
        const { map } = loaded();
        map.emit('mousemove', 'buildings-fill', { point: { x: 5, y: 6 }, features: [{ properties: { id: 'b1' } }] });
        map.emit('mouseenter', 'buildings-fill');
        overDot(map);
        map.emit('mouseleave', 'places-dots');
        map.queryResult = [{ properties: { id: 'b1' } }];
        map.emit('moveend');
        expect(map.queryRenderedFeatures).toHaveBeenCalledWith({ x: 5, y: 6 }, { layers: ['buildings-fill'] });
      });

      it('does nothing before the style has loaded', () => {
        const { map } = renderMap({ meta: placesMeta, places: placesProp(), onSelectPlace: vi.fn() });
        overDot(map);
        map.emit('moveend');
        expect(map.queryRenderedFeatures).not.toHaveBeenCalled();
      });

      it('ignores camera moves on a device that cannot hover', () => {
        vi.stubGlobal('matchMedia', () => ({ matches: false }));
        const { map } = loaded();
        overDot(map);
        map.emit('moveend');
        expect(map.queryRenderedFeatures).not.toHaveBeenCalled();
      });
    });

    describe('click', () => {
      it('reports the row index and the coordinates of the dot under the click, and nothing about a building', () => {
        const { map, onSelect, onSelectPlace } = loaded();
        map.placeResult = [dot(2)];
        map.queryResult = [tileFeature('b1')];
        click(map);
        expect(onSelectPlace).toHaveBeenCalledTimes(1);
        expect(onSelectPlace).toHaveBeenCalledWith({ i: 2, cx: -122.4, cy: 37.75 });
        expect(onSelect).not.toHaveBeenCalled();
      });

      it('asks for the places layers first, the dots and then the clusters, and asks for no building once a dot is found', () => {
        const { map } = loaded();
        map.placeResult = [dot(0)];
        click(map);
        expect(map.queryRenderedFeatures).toHaveBeenCalledTimes(1);
        expect(map.queryRenderedFeatures).toHaveBeenCalledWith({ x: 10, y: 20 }, { layers: ['places-dots', 'places-clusters'] });
      });

      it('asks for the building fill second when there is no place under the click', () => {
        const { map, onSelect } = loaded();
        map.placeResult = [];
        map.queryResult = [tileFeature('b1', -122.4095, 37.7605, 'mission')];
        click(map);
        expect(map.queryRenderedFeatures.mock.calls.map(([, options]) => (options as { layers: string[] }).layers)).toEqual([
          ['places-dots', 'places-clusters'],
          ['buildings-fill'],
        ]);
        expect(onSelect).toHaveBeenCalledWith({ id: 'b1', nb: 'mission', cx: -122.4095, cy: 37.7605 });
      });

      it('takes the coordinates from the row, not from the rounded geometry of the rendered tile', () => {
        const { map, onSelectPlace } = loaded();
        map.placeResult = [dot(1, [-122.410001, 37.770001])];
        click(map);
        expect(onSelectPlace).toHaveBeenCalledWith({ i: 1, cx: -122.41, cy: 37.77 });
      });

      it('takes the first dot when several are under the click', () => {
        const { map, onSelectPlace } = loaded();
        map.placeResult = [dot(1), dot(0)];
        click(map);
        expect(onSelectPlace).toHaveBeenCalledWith(expect.objectContaining({ i: 1 }));
      });

      it('closes the place when the click lands on a building: it reports the building and no place', () => {
        const { map, onSelect, onSelectPlace } = loaded({ selectedPlace: placeAt(1) });
        map.queryResult = [tileFeature('b1')];
        click(map);
        expect(onSelect).toHaveBeenCalledWith({ id: 'b1', nb: 'mission', cx: -122.4095, cy: 37.7605 });
        expect(onSelectPlace).toHaveBeenCalledWith(null);
      });

      it('reports no building and no place when the click lands on empty ground', () => {
        const { map, onSelect, onSelectPlace } = loaded({ selectedPlace: placeAt(1) });
        click(map);
        expect(onSelect).toHaveBeenCalledWith(null);
        expect(onSelectPlace).toHaveBeenCalledWith(null);
      });

      it('ignores a dot whose row index is not a row, or that carries no index, and goes on to the buildings', () => {
        const { map, onSelect, onSelectPlace } = loaded();
        map.placeResult = [{ properties: { i: 99, g: 0 }, geometry: { type: 'Point', coordinates: [0, 0] } }, { properties: { g: 0 } }, { properties: {} }];
        map.queryResult = [tileFeature('b1')];
        click(map);
        expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'b1' }));
        expect(onSelectPlace).toHaveBeenCalledWith(null);
      });

      it('does not move the camera by itself for a dot: it only reports', () => {
        const { map } = loaded();
        map.placeResult = [dot(0)];
        click(map);
        expect(map.easeTo).not.toHaveBeenCalled();
      });

      describe('on a cluster', () => {
        it('zooms in to where the cluster falls apart, centered on it, and selects nothing', async () => {
          const { map, onSelect, onSelectPlace } = loaded();
          map.expansionZoom = 16.5;
          map.placeResult = [cluster(42, [-122.41, 37.76])];
          map.queryResult = [tileFeature('b1')];
          click(map);
          expect(map.sources.places!.getClusterExpansionZoom).toHaveBeenCalledWith(42);
          await flush();
          expect(map.easeTo).toHaveBeenCalledTimes(1);
          expect(map.easeTo).toHaveBeenCalledWith({ center: [-122.41, 37.76], zoom: 16.5 });
          expect(onSelect).not.toHaveBeenCalled();
          expect(onSelectPlace).not.toHaveBeenCalled();
          expect(map.queryRenderedFeatures).toHaveBeenCalledTimes(1);
        });

        it('does not move before the cluster has said where to zoom', () => {
          const { map } = loaded();
          map.placeResult = [cluster(42, [-122.41, 37.76])];
          click(map);
          expect(map.easeTo).not.toHaveBeenCalled();
        });

        it('stays quiet when the cluster cannot say where to zoom', async () => {
          const { map, onSelect, onSelectPlace } = loaded();
          map.placeResult = [cluster(42, [-122.41, 37.76])];
          map.sources.places!.getClusterExpansionZoom.mockReturnValueOnce(Promise.reject(new Error('gone')));
          click(map);
          await flush();
          expect(map.easeTo).not.toHaveBeenCalled();
          expect(onSelect).not.toHaveBeenCalled();
          expect(onSelectPlace).not.toHaveBeenCalled();
        });

        it('does not move a map that was removed while the cluster was answering', async () => {
          const { map, unmount } = loaded();
          map.placeResult = [cluster(42, [-122.41, 37.76])];
          click(map);
          unmount();
          await flush();
          expect(map.easeTo).not.toHaveBeenCalled();
        });

        it('takes a cluster that is above a dot first, as the layers are ordered', () => {
          const { map, onSelectPlace } = loaded();
          map.placeResult = [cluster(7, [-122.4, 37.7]), dot(0)];
          click(map);
          expect(onSelectPlace).not.toHaveBeenCalled();
          expect(map.sources.places!.getClusterExpansionZoom).toHaveBeenCalledWith(7);
        });

        it('ignores a cluster with no id', () => {
          const { map, onSelect } = loaded();
          map.placeResult = [{ properties: { cluster: true, point_count: 3 }, geometry: { type: 'Point', coordinates: [-122.4, 37.7] } }];
          map.queryResult = [tileFeature('b1')];
          click(map);
          expect(map.sources.places!.getClusterExpansionZoom).not.toHaveBeenCalled();
          expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'b1' }));
        });
      });

      describe('when there are no places to hit', () => {
        it('asks for the buildings only when meta.places is absent', () => {
          const { map, onSelect } = renderMap({ places: placesProp() });
          map.emit('load');
          map.placeResult = [dot(0)];
          map.queryResult = [tileFeature('b1')];
          click(map);
          expect(map.queryRenderedFeatures.mock.calls.map(([, options]) => (options as { layers: string[] }).layers)).toEqual([['buildings-fill']]);
          expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'b1' }));
        });

        it('asks for the buildings only while the rows have not arrived: asking for a layer that is not there finds nothing at all', () => {
          const { map, onSelect } = renderMap({ meta: placesMeta, places: placesProp({ rows: null }), onSelectPlace: vi.fn() });
          map.emit('load');
          map.queryResult = [tileFeature('b1')];
          click(map);
          expect(map.queryRenderedFeatures.mock.calls.map(([, options]) => (options as { layers: string[] }).layers)).toEqual([['buildings-fill']]);
          expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'b1' }));
        });

        it('asks for the buildings only while the places are switched off, and selects the building under a hidden dot', () => {
          const { map, onSelect, onSelectPlace } = loaded({ places: placesProp({ visible: false }) });
          map.placeResult = [dot(0)];
          map.queryResult = [tileFeature('b1')];
          click(map);
          expect(map.queryRenderedFeatures.mock.calls.map(([, options]) => (options as { layers: string[] }).layers)).toEqual([['buildings-fill']]);
          expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'b1' }));
          expect(onSelectPlace).toHaveBeenCalledWith(null);
        });

        it('finds dots again when the places are switched back on', () => {
          const { map, update, onSelectPlace } = loaded({ places: placesProp({ visible: false }) });
          update({ places: placesProp({ visible: true }) });
          map.placeResult = [dot(0)];
          click(map);
          expect(onSelectPlace).toHaveBeenCalledWith(expect.objectContaining({ i: 0 }));
        });

        it('does nothing before the style has loaded', () => {
          const onSelectPlace = vi.fn();
          const { map, onSelect } = renderMap({ meta: placesMeta, places: placesProp(), onSelectPlace });
          map.placeResult = [dot(0)];
          click(map);
          expect(onSelect).not.toHaveBeenCalled();
          expect(onSelectPlace).not.toHaveBeenCalled();
          expect(map.queryRenderedFeatures).not.toHaveBeenCalled();
        });

        it('works with no onSelectPlace given: a click on a dot is just ignored', () => {
          const { map, onSelect } = renderMap({ meta: placesMeta, places: placesProp() });
          map.emit('load');
          map.placeResult = [dot(0)];
          expect(() => click(map)).not.toThrow();
          expect(onSelect).not.toHaveBeenCalled();
        });
      });
    });

    describe('the cursor', () => {
      it.each([['places-dots'], ['places-clusters']])('is a pointer over %s, and back to the default after it', (layer) => {
        const { map } = loaded();
        map.emit('mouseenter', layer);
        expect(map.canvas.style.cursor).toBe('pointer');
        map.emit('mouseleave', layer);
        expect(map.canvas.style.cursor).toBe('');
      });

      it('stays a pointer over the building under a dot after the pointer leaves the dot, until it leaves the building', () => {
        const { map } = loaded();
        map.emit('mouseenter', 'buildings-fill');
        map.emit('mouseenter', 'places-dots');
        map.emit('mouseleave', 'places-dots');
        expect(map.canvas.style.cursor).toBe('pointer');
        map.emit('mouseleave', 'buildings-fill');
        expect(map.canvas.style.cursor).toBe('');
      });

      it('stays a pointer over the dot after the pointer leaves the building it lies on', () => {
        const { map } = loaded();
        map.emit('mouseenter', 'buildings-fill');
        map.emit('mouseenter', 'places-dots');
        map.emit('mouseleave', 'buildings-fill');
        expect(map.canvas.style.cursor).toBe('pointer');
        map.emit('mouseleave', 'places-dots');
        expect(map.canvas.style.cursor).toBe('');
      });

      it('still follows the buildings alone when the camera moves under a still pointer', () => {
        const { map } = loaded();
        map.emit('mousemove', 'buildings-fill', { point: { x: 5, y: 6 }, features: [{ properties: { id: 'b1' } }] });
        map.queryResult = [{ properties: { id: 'b1' } }];
        map.emit('moveend');
        expect(map.canvas.style.cursor).toBe('pointer');
        map.queryResult = [];
        map.emit('moveend');
        expect(map.canvas.style.cursor).toBe('');
      });
    });
  });

  it('removes the map when unmounted', () => {
    const { map, unmount } = renderMap();
    unmount();
    expect(map.remove).toHaveBeenCalledTimes(1);
  });

  it('ignores a style load that finishes after unmount', () => {
    const { map, unmount } = renderMap();
    unmount();
    map.emit('load');
    expect(map.addSource).not.toHaveBeenCalled();
  });
});
