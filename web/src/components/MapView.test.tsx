import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import type { Meta, Selection } from '../data/types';
import { boundsRectangle } from '../lib/geometry';
import { fillColorExpression, fillOpacityExpression, idFilter, selectedOutlineFilter } from '../lib/mapStyle';
import { MapView } from './MapView';

type Handler = (event?: unknown) => void;

const mocks = vi.hoisted(() => {
  /** What happened, in order: the protocol registered and a map made. */
  const order: string[] = [];
  class MockMap {
    static instances: MockMap[] = [];
    handlers: { type: string; layer: string | null; handler: Handler }[] = [];
    canvas = { style: { cursor: '' } };
    queryResult: unknown[] = [];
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
    addSource = vi.fn();
    removeSource = vi.fn();
    addLayer = vi.fn();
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
    queryRenderedFeatures = vi.fn((_point?: unknown, _options?: unknown) => this.queryResult);
    remove = vi.fn();
    emit(type: string, layer: string | null = null, event: unknown = {}) {
      for (const h of this.handlers) if (h.type === type && h.layer === layer) h.handler(event);
    }
  }
  class MockAttributionControl {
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
