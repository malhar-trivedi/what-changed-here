import { AttributionControl, Map as MapLibreMap } from 'maplibre-gl';
import { useEffect, useRef } from 'react';
import type { BuildingCollection } from '../data/types';
import { pickBuildingId } from '../lib/buildingId';
import {
  CHANGE_COLORS,
  FILL_LAYER_ID,
  INITIAL_CENTER,
  INITIAL_ZOOM,
  OUTLINE_LAYER_ID,
  SOURCE_ID,
  STYLE_URL,
  fillColorExpression,
  fillOpacityExpression,
  selectedOutlineFilter,
} from '../lib/mapStyle';

type Props = {
  buildings: BuildingCollection;
  year: number;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
};

export function MapView({ buildings, year, selectedId, onSelect }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  /** The map once its style has loaded and the building layers exist; null before and after. */
  const readyMap = useRef<MapLibreMap | null>(null);
  /** Newest props, so the long-lived map callbacks never act on stale ones. */
  const latest = useRef({ year, selectedId, onSelect });

  useEffect(() => {
    latest.current = { year, selectedId, onSelect };
  });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const map = new MapLibreMap({
      container,
      style: STYLE_URL,
      center: INITIAL_CENTER,
      zoom: INITIAL_ZOOM,
      attributionControl: false,
    });
    map.addControl(new AttributionControl({ compact: true }), 'top-right');
    let disposed = false;

    map.on('load', () => {
      if (disposed) return;
      const { year: currentYear, selectedId: currentId } = latest.current;
      map.addSource(SOURCE_ID, { type: 'geojson', data: buildings, promoteId: 'id' });
      map.addLayer({
        id: FILL_LAYER_ID,
        type: 'fill',
        source: SOURCE_ID,
        paint: {
          'fill-color': fillColorExpression(currentYear),
          'fill-opacity': fillOpacityExpression(currentYear),
        },
      });
      map.addLayer({
        id: OUTLINE_LAYER_ID,
        type: 'line',
        source: SOURCE_ID,
        filter: selectedOutlineFilter(currentId),
        paint: { 'line-color': CHANGE_COLORS.selected, 'line-width': 2 },
      });
      readyMap.current = map;
    });

    map.on('click', (event) => {
      if (!readyMap.current) return;
      const features = map.queryRenderedFeatures(event.point, { layers: [FILL_LAYER_ID] });
      latest.current.onSelect(pickBuildingId(features));
    });
    map.on('mouseenter', FILL_LAYER_ID, () => {
      map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', FILL_LAYER_ID, () => {
      map.getCanvas().style.cursor = '';
    });

    return () => {
      disposed = true;
      readyMap.current = null;
      map.remove();
    };
  }, [buildings]);

  // Changing the year only swaps the paint expressions; the source is never reloaded.
  useEffect(() => {
    const map = readyMap.current;
    if (!map) return;
    map.setPaintProperty(FILL_LAYER_ID, 'fill-color', fillColorExpression(year));
    map.setPaintProperty(FILL_LAYER_ID, 'fill-opacity', fillOpacityExpression(year));
  }, [year]);

  useEffect(() => {
    readyMap.current?.setFilter(OUTLINE_LAYER_ID, selectedOutlineFilter(selectedId));
  }, [selectedId]);

  return <div ref={containerRef} className="map" />;
}
