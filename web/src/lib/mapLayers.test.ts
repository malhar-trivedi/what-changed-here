import { fillColorExpression, fillOpacityExpression, selectedOutlineFilter } from './mapStyle';
import { coverageLayer, fillLayer, outlineCasingLayer, outlineLayer } from './mapLayers';

describe('fillLayer', () => {
  it('colors the buildings by the selected year', () => {
    expect(fillLayer(2021)).toEqual({
      id: 'buildings-fill',
      type: 'fill',
      source: 'buildings',
      paint: { 'fill-color': fillColorExpression(2021), 'fill-opacity': fillOpacityExpression(2021) },
    });
  });
});

describe('the selection outline', () => {
  it('has a wide dark casing, 5 px, for the selected building only', () => {
    expect(outlineCasingLayer('b1')).toEqual({
      id: 'buildings-outline-casing',
      type: 'line',
      source: 'buildings',
      filter: selectedOutlineFilter('b1'),
      paint: { 'line-color': '#1F2A2E', 'line-width': 5 },
    });
  });

  it('has a lavender line, 2.5 px, for the selected building only', () => {
    expect(outlineLayer('b1')).toEqual({
      id: 'buildings-outline',
      type: 'line',
      source: 'buildings',
      filter: selectedOutlineFilter('b1'),
      paint: { 'line-color': '#C9A8FF', 'line-width': 2.5 },
    });
  });

  it('matches nothing when no building is selected', () => {
    expect(outlineCasingLayer(null).filter).toEqual(selectedOutlineFilter(null));
    expect(outlineLayer(null).filter).toEqual(selectedOutlineFilter(null));
  });
});

describe('coverageLayer', () => {
  it('is a thin dashed slate line over the coverage source', () => {
    expect(coverageLayer()).toEqual({
      id: 'coverage-outline',
      type: 'line',
      source: 'coverage',
      paint: { 'line-color': '#6E8388', 'line-width': 1, 'line-dasharray': [2, 2] },
    });
  });
});
