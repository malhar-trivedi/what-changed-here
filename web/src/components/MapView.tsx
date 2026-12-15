import { AttributionControl, Map as MapLibreMap, type PointLike } from 'maplibre-gl';
import { useEffect, useRef } from 'react';
import type { BuildingCollection } from '../data/types';
import { pickBuildingId } from '../lib/buildingId';
import { selectionCamera } from '../lib/camera';
import { boundsRectangle, collectionBounds, featureCentroid } from '../lib/geometry';
import { coverageLayer, fillLayer, hoverLayer, outlineCasingLayer, outlineLayer } from '../lib/mapLayers';
import {
  COVERAGE_SOURCE_ID,
  FILL_LAYER_ID,
  HOVER_LAYER_ID,
  INITIAL_CENTER,
  INITIAL_ZOOM,
  MAX_BOUNDS,
  MIN_ZOOM,
  OUTLINE_CASING_LAYER_ID,
  OUTLINE_LAYER_ID,
  SOURCE_ID,
  STYLE_URL,
  fillColorExpression,
  fillOpacityExpression,
  idFilter,
  selectedOutlineFilter,
} from '../lib/mapStyle';

type Props = {
  buildings: BuildingCollection;
  year: number;
  /** Colors the buildings by their storefront-only codes instead of the all-registrations codes. */
  storefrontOnly: boolean;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
};

/** Whether the primary input can hover. jsdom has no matchMedia, so tests default to true. */
const canHover = () => typeof window.matchMedia !== 'function' || window.matchMedia('(hover: hover)').matches;

export function MapView({ buildings, year, storefrontOnly, selectedId, onSelect }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  /** The map once its style has loaded and the building layers exist; null before and after. */
  const readyMap = useRef<MapLibreMap | null>(null);
  /** Newest props, so the long-lived map callbacks never act on stale ones. */
  const latest = useRef({ year, storefrontOnly, selectedId, onSelect });

  useEffect(() => {
    latest.current = { year, storefrontOnly, selectedId, onSelect };
  });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const map = new MapLibreMap({
      container,
      style: STYLE_URL,
      center: INITIAL_CENTER,
      zoom: INITIAL_ZOOM,
      minZoom: MIN_ZOOM,
      maxBounds: MAX_BOUNDS,
      attributionControl: false,
    });
    map.addControl(new AttributionControl({ compact: true }), 'top-right');
    let disposed = false;

    const featuresById = new Map(buildings.features.map((feature) => [feature.properties.id, feature]));

    map.on('load', () => {
      if (disposed) return;
      const { year: currentYear, storefrontOnly: currentStorefrontOnly, selectedId: currentId } = latest.current;
      // The coverage outline goes in first, so every building layer is drawn over it.
      const coverage = collectionBounds(buildings);
      if (coverage) {
        map.addSource(COVERAGE_SOURCE_ID, { type: 'geojson', data: boundsRectangle(coverage) });
        map.addLayer(coverageLayer());
      }
      map.addSource(SOURCE_ID, { type: 'geojson', data: buildings, promoteId: 'id' });
      map.addLayer(fillLayer(currentYear, currentStorefrontOnly));
      // Under the selection casing, so a selected building keeps its outline on top.
      map.addLayer(hoverLayer(null));
      map.addLayer(outlineCasingLayer(currentId));
      map.addLayer(outlineLayer(currentId));
      readyMap.current = map;
    });

    map.on('click', (event) => {
      if (!readyMap.current) return;
      const features = map.queryRenderedFeatures(event.point, { layers: [FILL_LAYER_ID] });
      const id = pickBuildingId(features);
      latest.current.onSelect(id);
      if (id === null) return; // clearing the selection leaves the camera where it is
      const feature = featuresById.get(id);
      const center = feature ? featureCentroid(feature) : null;
      if (center) {
        const zoom = map.getZoom();
        map.easeTo(selectionCamera({ center, zoom, width: window.innerWidth, height: window.innerHeight }));
      }
    });
    // The hover line is for devices that can hover. Moves fire constantly, so the map is touched only
    // when the hovered building changes. A camera move under a still pointer fires no mouse event, so
    // `moveend` re-checks what is under the last known pointer position.
    let hoveredId: string | null = null;
    let pointer: PointLike | null = null;
    const setHovered = (id: string | null) => {
      if (id === hoveredId || !readyMap.current) return;
      hoveredId = id;
      map.setFilter(HOVER_LAYER_ID, idFilter(id));
    };
    if (canHover()) {
      map.on('mousemove', FILL_LAYER_ID, (event) => {
        pointer = event.point;
        setHovered(pickBuildingId(event.features ?? []));
      });
      map.on('moveend', () => {
        if (!pointer || !readyMap.current) return;
        const id = pickBuildingId(map.queryRenderedFeatures(pointer, { layers: [FILL_LAYER_ID] }));
        setHovered(id);
        map.getCanvas().style.cursor = id === null ? '' : 'pointer';
      });
    }
    map.on('mouseenter', FILL_LAYER_ID, () => {
      map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', FILL_LAYER_ID, () => {
      pointer = null;
      map.getCanvas().style.cursor = '';
      setHovered(null);
    });

    return () => {
      disposed = true;
      readyMap.current = null;
      map.remove();
    };
  }, [buildings]);

  // Changing the year or the storefront filter only swaps the paint expressions, which read another property of
  // the same features; the source is never reloaded.
  useEffect(() => {
    const map = readyMap.current;
    if (!map) return;
    map.setPaintProperty(FILL_LAYER_ID, 'fill-color', fillColorExpression(year, storefrontOnly));
    map.setPaintProperty(FILL_LAYER_ID, 'fill-opacity', fillOpacityExpression(year, storefrontOnly));
  }, [year, storefrontOnly]);

  useEffect(() => {
    const map = readyMap.current;
    if (!map) return;
    map.setFilter(OUTLINE_CASING_LAYER_ID, selectedOutlineFilter(selectedId));
    map.setFilter(OUTLINE_LAYER_ID, selectedOutlineFilter(selectedId));
  }, [selectedId]);

  return <div ref={containerRef} className="map" />;
}
