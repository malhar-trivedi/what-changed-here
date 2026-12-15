import type { FillLayerSpecification, LineLayerSpecification } from 'maplibre-gl';
import {
  CASING_COLOR,
  CHANGE_COLORS,
  COVERAGE_COLOR,
  COVERAGE_LAYER_ID,
  COVERAGE_SOURCE_ID,
  FILL_LAYER_ID,
  OUTLINE_CASING_LAYER_ID,
  OUTLINE_LAYER_ID,
  SOURCE_ID,
  fillColorExpression,
  fillOpacityExpression,
  selectedOutlineFilter,
} from './mapStyle';

/** Buildings filled by the year's change code. */
export const fillLayer = (year: number): FillLayerSpecification => ({
  id: FILL_LAYER_ID,
  type: 'fill',
  source: SOURCE_ID,
  paint: { 'fill-color': fillColorExpression(year), 'fill-opacity': fillOpacityExpression(year) },
});

/** Wide dark line under the lavender one, so the selection stands out on any fill. */
export const outlineCasingLayer = (selectedId: string | null): LineLayerSpecification => ({
  id: OUTLINE_CASING_LAYER_ID,
  type: 'line',
  source: SOURCE_ID,
  filter: selectedOutlineFilter(selectedId),
  paint: { 'line-color': CASING_COLOR, 'line-width': 5 },
});

export const outlineLayer = (selectedId: string | null): LineLayerSpecification => ({
  id: OUTLINE_LAYER_ID,
  type: 'line',
  source: SOURCE_ID,
  filter: selectedOutlineFilter(selectedId),
  paint: { 'line-color': CHANGE_COLORS.selected, 'line-width': 2.5 },
});

/** Thin dashed outline of the area the data covers. */
export const coverageLayer = (): LineLayerSpecification => ({
  id: COVERAGE_LAYER_ID,
  type: 'line',
  source: COVERAGE_SOURCE_ID,
  paint: { 'line-color': COVERAGE_COLOR, 'line-width': 1, 'line-dasharray': [2, 2] },
});
