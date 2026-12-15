import { render } from '@testing-library/react';
import type { BuildingCollection } from '../data/types';
import { fillColorExpression, fillOpacityExpression, selectedOutlineFilter } from '../lib/mapStyle';
import { MapView } from './MapView';

type Handler = (event?: unknown) => void;

const mocks = vi.hoisted(() => {
  class MockMap {
    static instances: MockMap[] = [];
    handlers: { type: string; layer: string | null; handler: Handler }[] = [];
    canvas = { style: { cursor: '' } };
    queryResult: unknown[] = [];
    constructor(public options: Record<string, unknown>) {
      MockMap.instances.push(this);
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
    setFilter = vi.fn();
    getCanvas = () => this.canvas;
    queryRenderedFeatures = vi.fn(() => this.queryResult);
    remove = vi.fn();
    emit(type: string, layer: string | null = null, event: unknown = {}) {
      for (const h of this.handlers) if (h.type === type && h.layer === layer) h.handler(event);
    }
  }
  class MockAttributionControl {
    constructor(public options: unknown) {}
  }
  return { MockMap, MockAttributionControl };
});

vi.mock('maplibre-gl', () => ({ Map: mocks.MockMap, AttributionControl: mocks.MockAttributionControl }));

const buildings: BuildingCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { id: 'b1', n: 1, y2020: 1 },
      geometry: { type: 'Polygon', coordinates: [[[-122.41, 37.76], [-122.409, 37.76], [-122.409, 37.761], [-122.41, 37.76]]] },
    },
  ],
};

const lastMap = () => mocks.MockMap.instances[mocks.MockMap.instances.length - 1] as InstanceType<typeof mocks.MockMap>;
const layerCall = (map: InstanceType<typeof mocks.MockMap>, id: string) =>
  map.addLayer.mock.calls.map(([layer]) => layer as Record<string, unknown>).find((layer) => layer.id === id);

function renderMap(props: Partial<React.ComponentProps<typeof MapView>> = {}) {
  const onSelect = vi.fn();
  const view = render(
    <MapView buildings={buildings} year={2020} selectedId={null} onSelect={onSelect} {...props} />,
  );
  return { ...view, onSelect, map: lastMap() };
}

beforeEach(() => {
  mocks.MockMap.instances.length = 0;
});

describe('MapView', () => {
  it('creates a map on the Mission with the OpenFreeMap positron style', () => {
    const { map } = renderMap();
    expect(mocks.MockMap.instances).toHaveLength(1);
    expect(map.options).toMatchObject({
      style: 'https://tiles.openfreemap.org/styles/positron',
      center: [-122.4148, 37.7599],
      zoom: 14.5,
    });
    expect(map.options.container).toBeInstanceOf(HTMLElement);
  });

  it('adds nothing until the style has loaded', () => {
    const { map } = renderMap();
    expect(map.addSource).not.toHaveBeenCalled();
    expect(map.addLayer).not.toHaveBeenCalled();
  });

  it('adds the buildings as a GeoJSON source that promotes the id property', () => {
    const { map } = renderMap();
    map.emit('load');
    expect(map.addSource).toHaveBeenCalledTimes(1);
    expect(map.addSource).toHaveBeenCalledWith('buildings', {
      type: 'geojson',
      data: buildings,
      promoteId: 'id',
    });
  });

  it('adds a fill layer colored by the selected year', () => {
    const { map } = renderMap({ year: 2021 });
    map.emit('load');
    expect(layerCall(map, 'buildings-fill')).toEqual({
      id: 'buildings-fill',
      type: 'fill',
      source: 'buildings',
      paint: {
        'fill-color': fillColorExpression(2021),
        'fill-opacity': fillOpacityExpression(2021),
      },
    });
  });

  it('adds a lavender 2 px outline layer driven by the selected id', () => {
    const { map } = renderMap({ selectedId: 'b1' });
    map.emit('load');
    expect(layerCall(map, 'buildings-outline')).toEqual({
      id: 'buildings-outline',
      type: 'line',
      source: 'buildings',
      filter: selectedOutlineFilter('b1'),
      paint: { 'line-color': '#C9A8FF', 'line-width': 2 },
    });
  });

  it('only swaps the paint expressions when the year changes', () => {
    const { map, rerender, onSelect } = renderMap({ year: 2020 });
    map.emit('load');
    rerender(<MapView buildings={buildings} year={2018} selectedId={null} onSelect={onSelect} />);
    expect(map.setPaintProperty).toHaveBeenCalledWith('buildings-fill', 'fill-color', fillColorExpression(2018));
    expect(map.setPaintProperty).toHaveBeenCalledWith('buildings-fill', 'fill-opacity', fillOpacityExpression(2018));
    expect(mocks.MockMap.instances).toHaveLength(1);
    expect(map.addSource).toHaveBeenCalledTimes(1);
    expect(map.removeSource).not.toHaveBeenCalled();
    expect(map.remove).not.toHaveBeenCalled();
  });

  it('does not touch layers for a year change before the style has loaded', () => {
    const { map, rerender, onSelect } = renderMap({ year: 2020 });
    rerender(<MapView buildings={buildings} year={2018} selectedId={null} onSelect={onSelect} />);
    expect(map.setPaintProperty).not.toHaveBeenCalled();
    map.emit('load');
    expect(layerCall(map, 'buildings-fill')).toMatchObject({
      paint: { 'fill-color': fillColorExpression(2018) },
    });
  });

  it('moves the outline when the selection changes', () => {
    const { map, rerender, onSelect } = renderMap();
    map.emit('load');
    rerender(<MapView buildings={buildings} year={2020} selectedId="b1" onSelect={onSelect} />);
    expect(map.setFilter).toHaveBeenLastCalledWith('buildings-outline', selectedOutlineFilter('b1'));
    rerender(<MapView buildings={buildings} year={2020} selectedId={null} onSelect={onSelect} />);
    expect(map.setFilter).toHaveBeenLastCalledWith('buildings-outline', selectedOutlineFilter(null));
  });

  it('selects the building under a click', () => {
    const { map, onSelect } = renderMap();
    map.emit('load');
    map.queryResult = [{ properties: { id: 'b1' } }];
    map.emit('click', null, { point: { x: 10, y: 20 } });
    expect(map.queryRenderedFeatures).toHaveBeenCalledWith({ x: 10, y: 20 }, { layers: ['buildings-fill'] });
    expect(onSelect).toHaveBeenCalledWith('b1');
  });

  it('clears the selection when the click lands on empty map', () => {
    const { map, onSelect } = renderMap({ selectedId: 'b1' });
    map.emit('load');
    map.queryResult = [];
    map.emit('click', null, { point: { x: 0, y: 0 } });
    expect(onSelect).toHaveBeenCalledWith(null);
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
