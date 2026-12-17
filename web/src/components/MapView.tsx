import { AttributionControl, Map as MapLibreMap, type GeoJSONSource, type PointLike } from 'maplibre-gl';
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
import {
  PLACES_SOURCE_ID,
  PLACE_CLUSTER_LAYER_ID,
  PLACE_DOT_LAYER_ID,
  PLACE_LAYER_IDS,
  PLACE_SELECTED_LAYER_ID,
  pickPlaceHit,
  placeClusterCountLayer,
  placeClusterLayer,
  placeDotLayer,
  placeSelectedLayer,
  placesSourceSpec,
  selectedPlaceFilter,
} from '../lib/placeLayers';
import { placeFeatures, type PlaceRow, type PlaceSelection } from '../lib/places';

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
  /**
   * The Overture places drawn as dots and clusters: the rows (null while they load, or for a bundle with no
   * `meta.places`, which gets no places layer at all), the group of rows to show (null for all) and whether the
   * dots are switched on. They ignore the year and the storefront filter.
   */
  places?: PlacesProp;
  /** The selected place, which the map rings. */
  selectedPlace?: { i: number } | null;
  /** The place under a click, or null when the click landed on anything else. A click on a cluster zooms in and reports nothing. */
  onSelectPlace?: (place: PlaceSelection | null) => void;
};

export type PlacesProp = { rows: PlaceRow[] | null; group: number | null; visible: boolean };

const NO_PLACES: PlacesProp = { rows: null, group: null, visible: true };
const ignorePlace = () => {};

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

/** Adds the places source and its four layers on top of everything, with no position: above every basemap label. */
function addPlaces(map: MapLibreMap, rows: readonly PlaceRow[], group: number | null, visible: boolean, selected: number | null) {
  map.addSource(PLACES_SOURCE_ID, placesSourceSpec(placeFeatures(rows, group)));
  map.addLayer(placeClusterLayer(visible));
  map.addLayer(placeClusterCountLayer(visible));
  map.addLayer(placeDotLayer(visible));
  map.addLayer(placeSelectedLayer(selected, visible));
}

export function MapView({
  meta,
  year,
  storefrontOnly,
  selection,
  onSelect,
  focusBounds = null,
  places = NO_PLACES,
  selectedPlace = null,
  onSelectPlace = ignorePlace,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  /** The map from its creation to its removal; the camera needs no style, so this is set before `load`. */
  const mapRef = useRef<MapLibreMap | null>(null);
  /** The map once its style has loaded and the building layers exist; null before and after. */
  const readyMap = useRef<MapLibreMap | null>(null);
  /** Whether the places source and layers are on the current map. */
  const placesOnMap = useRef(false);
  /** Newest props, so the long-lived map callbacks never act on stale ones. */
  const latest = useRef({ year, storefrontOnly, selection, onSelect, focusBounds, places, selectedPlace, onSelectPlace });
  const selectedId = selection?.id ?? null;
  const hasPlacesFile = meta.places !== undefined;
  const { rows: placeRows, group: placeGroup, visible: placesVisible } = places;
  const selectedPlaceIndex = selectedPlace?.i ?? null;
  /** The buildings source reported an error and has not loaded since: the map would show no buildings and say nothing. */
  const [tilesFailed, setTilesFailed] = useState(false);

  useEffect(() => {
    latest.current = { year, storefrontOnly, selection, onSelect, focusBounds, places, selectedPlace, onSelectPlace };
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
      // The places go above everything, basemap labels included. A bundle without places has none, and so has a map
      // whose rows have not arrived yet: the effect below adds them then.
      const { places: currentPlaces, selectedPlace: currentPlace } = latest.current;
      if (meta.places && currentPlaces.rows) {
        addPlaces(map, currentPlaces.rows, currentPlaces.group, currentPlaces.visible, currentPlace?.i ?? null);
        placesOnMap.current = true;
      }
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
    // The places layers are asked first, as they are drawn on top: a dot hides the building under it, and a cluster
    // is zoomed into. They are asked only when they exist and are shown, because a query that names a layer the
    // style does not have finds nothing at all, buildings included.
    map.on('click', (event) => {
      if (!readyMap.current) return;
      const { places: current, onSelectPlace: selectPlace } = latest.current;
      if (placesOnMap.current && current.visible && current.rows) {
        const found = map.queryRenderedFeatures(event.point, { layers: [PLACE_DOT_LAYER_ID, PLACE_CLUSTER_LAYER_ID] });
        const hit = pickPlaceHit(found, current.rows);
        if (hit?.kind === 'place') {
          selectPlace(hit.place);
          return;
        }
        if (hit?.kind === 'cluster') {
          // Zoom to where the cluster falls apart. A cluster selects nothing.
          map
            .getSource<GeoJSONSource>(PLACES_SOURCE_ID)
            ?.getClusterExpansionZoom(hit.clusterId)
            .then(
              (zoom) => {
                if (!disposed) map.easeTo({ center: hit.center, zoom });
              },
              () => {},
            );
          return;
        }
      }
      const features = map.queryRenderedFeatures(event.point, { layers: [FILL_LAYER_ID] });
      selectPlace(null);
      latest.current.onSelect(pickSelection(features));
    });
    // The pointer cursor shows over a building and over a dot or a cluster. A dot lies on a building, so the two are
    // tracked apart: leaving one must not hide the cursor while the other is still under the pointer.
    let overBuilding = false;
    let overPlace = false;
    const syncCursor = () => {
      map.getCanvas().style.cursor = overBuilding || overPlace ? 'pointer' : '';
    };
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
        overBuilding = id !== null;
        syncCursor();
      });
    }
    map.on('mouseenter', FILL_LAYER_ID, () => {
      overBuilding = true;
      syncCursor();
    });
    map.on('mouseleave', FILL_LAYER_ID, () => {
      pointer = null;
      overBuilding = false;
      syncCursor();
      setHovered(null);
    });
    // Listeners on a layer that is not there yet are fine: they act once it exists.
    let placesUnderPointer = 0;
    for (const layerId of [PLACE_DOT_LAYER_ID, PLACE_CLUSTER_LAYER_ID]) {
      map.on('mouseenter', layerId, () => {
        placesUnderPointer += 1;
        overPlace = true;
        syncCursor();
      });
      map.on('mouseleave', layerId, () => {
        placesUnderPointer = Math.max(0, placesUnderPointer - 1);
        overPlace = placesUnderPointer > 0;
        syncCursor();
      });
    }

    return () => {
      disposed = true;
      placesOnMap.current = false;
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

  // The places: the rows arrive after the map has loaded (they are fetched on demand), so the source and layers are
  // added then. A map with them only swaps the data of its source, when the group changes.
  useEffect(() => {
    const map = readyMap.current;
    if (!map || !hasPlacesFile || !placeRows) return;
    if (!placesOnMap.current) {
      const { places: current, selectedPlace: currentPlace } = latest.current;
      addPlaces(map, placeRows, placeGroup, current.visible, currentPlace?.i ?? null);
      placesOnMap.current = true;
    } else {
      map.getSource<GeoJSONSource>(PLACES_SOURCE_ID)?.setData(placeFeatures(placeRows, placeGroup));
    }
  }, [hasPlacesFile, placeRows, placeGroup]);

  useEffect(() => {
    const map = readyMap.current;
    if (!map || !placesOnMap.current) return;
    for (const id of PLACE_LAYER_IDS) map.setLayoutProperty(id, 'visibility', placesVisible ? 'visible' : 'none');
  }, [placesVisible]);

  useEffect(() => {
    const map = readyMap.current;
    if (!map || !placesOnMap.current) return;
    map.setFilter(PLACE_SELECTED_LAYER_ID, selectedPlaceFilter(selectedPlaceIndex));
  }, [selectedPlaceIndex]);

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
