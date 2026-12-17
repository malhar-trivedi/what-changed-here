import { AttributionControl, Map as MapLibreMap, type PointLike } from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';
import type { Bbox, Meta, Selection } from '../data/types';
import { pickBuildingId, pickSelection } from '../lib/buildingId';
import { buildingSourceSpec, registerPmtilesProtocol } from '../lib/buildingSource';
import { selectionCamera } from '../lib/camera';
import { boundsRectangle } from '../lib/geometry';
import { coverageLayer, fillLayer, hoverLayer, outlineCasingLayer, outlineLayer } from '../lib/mapLayers';
import {
  COVERAGE_SOURCE_ID,
  FILL_LAYER_ID,
  FIT_PADDING_PX,
  HOVER_LAYER_ID,
  MAX_BOUNDS,
  MIN_ZOOM,
  OUTLINE_CASING_LAYER_ID,
  OUTLINE_LAYER_ID,
  SOURCE_ID,
  STYLE_URL,
  fillColorExpression,
  fillOpacityExpression,
  firstSymbolLayerId,
  idFilter,
  selectedOutlineFilter,
} from '../lib/mapStyle';

/** A request to show an area: the map fits `bbox` each time `nonce` is a new number, so the same area can be asked for again. */
export type FocusBounds = { bbox: Bbox; nonce: number };

/** Space left around a focused area, in pixels. */
const FOCUS_PADDING_PX = 60;

type Props = {
  /** Where the building tiles are, and the area of the data, which the map opens on. */
  meta: Meta;
  year: number;
  /** Colors the buildings by their storefront-only codes instead of the all-registrations codes. */
  storefrontOnly: boolean;
  /** The selected building. The map outlines it and, when it changes to another building, flies to it. */
  selection: Selection | null;
  /** The building under a click, or null for empty ground. */
  onSelect: (selection: Selection | null) => void;
  /** An area to show, such as a neighborhood the user chose. Null or absent leaves the map where it is. */
  focusBounds?: FocusBounds | null;
};

/** Whether the primary input can hover. jsdom has no matchMedia, so tests default to true. */
const canHover = () => typeof window.matchMedia !== 'function' || window.matchMedia('(hover: hover)').matches;

/** Brings a selected building into view, clear of the building panel. */
function flyTo(map: MapLibreMap, { cx, cy }: Selection) {
  map.easeTo(
    selectionCamera({
      center: [cx, cy],
      zoom: map.getZoom(),
      width: window.innerWidth,
      height: window.innerHeight,
    }),
  );
}

export function MapView({ meta, year, storefrontOnly, selection, onSelect, focusBounds = null }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  /** The map from its creation to its removal; the camera needs no style, so this is set before `load`. */
  const mapRef = useRef<MapLibreMap | null>(null);
  /** The map once its style has loaded and the building layers exist; null before and after. */
  const readyMap = useRef<MapLibreMap | null>(null);
  /** Newest props, so the long-lived map callbacks never act on stale ones. */
  const latest = useRef({ year, storefrontOnly, selection, onSelect, focusBounds });
  const selectedId = selection?.id ?? null;
  /** The buildings source reported an error and has not loaded since: the map would show no buildings and say nothing. */
  const [tilesFailed, setTilesFailed] = useState(false);

  useEffect(() => {
    latest.current = { year, storefrontOnly, selection, onSelect, focusBounds };
  });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    registerPmtilesProtocol();
    const sourceLayer = meta.tiles.layer;
    const map = new MapLibreMap({
      container,
      style: STYLE_URL,
      bounds: meta.bbox,
      fitBoundsOptions: { padding: FIT_PADDING_PX },
      minZoom: MIN_ZOOM,
      maxBounds: MAX_BOUNDS,
      attributionControl: false,
    });
    map.addControl(new AttributionControl({ compact: true }), 'top-right');
    mapRef.current = map;
    let disposed = false;

    map.on('load', () => {
      if (disposed) return;
      const { year: currentYear, storefrontOnly: currentStorefrontOnly, selection: current } = latest.current;
      const currentId = current?.id ?? null;
      const basemapLayers = map.getStyle()?.layers ?? [];
      // The registry-colored footprints are the only buildings: the basemap's own are hidden.
      for (const layer of basemapLayers) {
        if ('source-layer' in layer && layer['source-layer'] === 'building') {
          map.setLayoutProperty(layer.id, 'visibility', 'none');
        }
      }
      // Every layer of ours goes in before the first label of the basemap, so park, stadium and street names are
      // drawn over the buildings. A style with no label layer takes them on top.
      const beforeId = firstSymbolLayerId(basemapLayers);
      // The coverage outline goes in first, so every building layer is drawn over it.
      map.addSource(COVERAGE_SOURCE_ID, { type: 'geojson', data: boundsRectangle(meta.bbox) });
      map.addLayer(coverageLayer(), beforeId);
      map.addSource(SOURCE_ID, buildingSourceSpec(meta));
      map.addLayer(fillLayer(sourceLayer, currentYear, currentStorefrontOnly), beforeId);
      // Under the selection casing, so a selected building keeps its outline on top.
      map.addLayer(hoverLayer(sourceLayer, null), beforeId);
      map.addLayer(outlineCasingLayer(sourceLayer, currentId), beforeId);
      map.addLayer(outlineLayer(sourceLayer, currentId), beforeId);
      readyMap.current = map;
      // A building picked while the style was still loading has had no flight yet.
      if (current) flyTo(map, current);
    });

    // A failed buildings source (a missing or unreadable pmtiles file) leaves a basemap with nothing on it, so it is
    // said out loud. Errors of the basemap are its own business. A source that loads afterwards, such as after a
    // transient network error, takes the notice away again.
    map.on('error', (event) => {
      if ((event as { sourceId?: string }).sourceId === SOURCE_ID) setTilesFailed(true);
    });
    map.on('sourcedata', (event) => {
      if (event.sourceId === SOURCE_ID && map.isSourceLoaded(SOURCE_ID)) setTilesFailed(false);
    });

    // A click only reports what is under it; the parent makes it the selection, and the effect below flies there.
    map.on('click', (event) => {
      if (!readyMap.current) return;
      const features = map.queryRenderedFeatures(event.point, { layers: [FILL_LAYER_ID] });
      latest.current.onSelect(pickSelection(features));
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
      mapRef.current = null;
      map.remove();
    };
  }, [meta]);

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

  // Whenever another building becomes the selection, from a click or from anywhere else, the camera follows. The
  // same building set again, or the selection cleared, leaves the camera where it is.
  useEffect(() => {
    const map = readyMap.current;
    const current = latest.current.selection;
    if (map && current) flyTo(map, current);
  }, [selectedId]);

  // Each new request fits the area in view. Nothing is fitted for a request already handled, or for none.
  const focusNonce = focusBounds?.nonce;
  useEffect(() => {
    const requested = latest.current.focusBounds;
    if (mapRef.current && requested) mapRef.current.fitBounds(requested.bbox, { padding: FOCUS_PADDING_PX });
  }, [focusNonce]);

  return (
    <>
      <div ref={containerRef} className="map" />
      {tilesFailed && (
        <div className="map-error" role="alert">
          <p>Could not load the buildings map.</p>
          <button type="button" className="map-error-reload" onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      )}
    </>
  );
}
