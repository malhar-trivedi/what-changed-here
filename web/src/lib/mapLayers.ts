import type { FillLayerSpecification, LineLayerSpecification } from 'maplibre-gl';
import {
  CASING_COLOR,
  CHANGE_COLORS,
  COVERAGE_COLOR,
  COVERAGE_LAYER_ID,
  COVERAGE_SOURCE_ID,
  FILL_LAYER_ID,
  HOVER_COLOR,
  HOVER_LAYER_ID,
  OUTLINE_CASING_LAYER_ID,
  OUTLINE_LAYER_ID,
  SOURCE_ID,
  fillColorExpression,
  fillOpacityExpression,
  idFilter,
  selectedOutlineFilter,
} from './mapStyle';

// The building layers read the layer of the vector tiles that meta.json names (`meta.tiles.layer`).

/** Buildings filled by the year's change code (the storefront-only code when `storefrontOnly`). */
export const fillLayer = (sourceLayer: string, year: number, storefrontOnly = false): FillLayerSpecification => ({
  id: FILL_LAYER_ID,
  type: 'fill',
  source: SOURCE_ID,
  'source-layer': sourceLayer,
  paint: {
    'fill-color': fillColorExpression(year, storefrontOnly),
    'fill-opacity': fillOpacityExpression(year, storefrontOnly),
  },
});

/** A thin dark line around the building under the mouse (nothing when none is hovered). */
export const hoverLayer = (sourceLayer: string, hoveredId: string | null): LineLayerSpecification => ({
  id: HOVER_LAYER_ID,
  type: 'line',
  source: SOURCE_ID,
  'source-layer': sourceLayer,
  filter: idFilter(hoveredId),
  paint: { 'line-color': HOVER_COLOR, 'line-width': 1.5 },
});

/** Wide dark line under the lavender one, so the selection stands out on any fill. */
export const outlineCasingLayer = (sourceLayer: string, selectedId: string | null): LineLayerSpecification => ({
  id: OUTLINE_CASING_LAYER_ID,
  type: 'line',
  source: SOURCE_ID,
  'source-layer': sourceLayer,
  filter: selectedOutlineFilter(selectedId),
  paint: { 'line-color': CASING_COLOR, 'line-width': 5 },
});

export const outlineLayer = (sourceLayer: string, selectedId: string | null): LineLayerSpecification => ({
  id: OUTLINE_LAYER_ID,
  type: 'line',
  source: SOURCE_ID,
  'source-layer': sourceLayer,
  filter: selectedOutlineFilter(selectedId),
  paint: { 'line-color': CHANGE_COLORS.selected, 'line-width': 2.5 },
});

/** Thin dashed outline of the area the data covers, drawn from a GeoJSON rectangle, not from the tiles. */
export const coverageLayer = (): LineLayerSpecification => ({
  id: COVERAGE_LAYER_ID,
  type: 'line',
  source: COVERAGE_SOURCE_ID,
  paint: { 'line-color': COVERAGE_COLOR, 'line-width': 1, 'line-dasharray': [2, 2] },
});
