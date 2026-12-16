import { fillColorExpression, fillOpacityExpression, idFilter, selectedOutlineFilter } from './mapStyle';
import { coverageLayer, fillLayer, hoverLayer, outlineCasingLayer, outlineLayer } from './mapLayers';

// The layer inside the vector tiles (`meta.tiles.layer`); a name unlike the source id, so a mix-up shows.
const L = 'footprints';

describe('fillLayer', () => {
  it('colors the buildings by the selected year', () => {
    expect(fillLayer(L, 2021)).toEqual({
      id: 'buildings-fill',
      type: 'fill',
      source: 'buildings',
      'source-layer': L,
      paint: { 'fill-color': fillColorExpression(2021), 'fill-opacity': fillOpacityExpression(2021) },
    });
  });
});

describe('fillLayer for storefronts only', () => {
  it('starts with the storefront expressions', () => {
    expect(fillLayer(L, 2021, true).paint).toEqual({
      'fill-color': fillColorExpression(2021, true),
      'fill-opacity': fillOpacityExpression(2021, true),
    });
    expect((fillLayer(L, 2021, true).paint?.['fill-color'] as unknown[])[1]).toEqual([
      'coalesce',
      ['get', 's2021'],
      ['get', 'y2021'],
    ]);
  });
});

describe('the selection outline', () => {
  it('has a wide dark casing, 5 px, for the selected building only', () => {
    expect(outlineCasingLayer(L, 'b1')).toEqual({
      id: 'buildings-outline-casing',
      type: 'line',
      source: 'buildings',
      'source-layer': L,
      filter: selectedOutlineFilter('b1'),
      paint: { 'line-color': '#1F2A2E', 'line-width': 5 },
    });
  });

  it('has a lavender line, 2.5 px, for the selected building only', () => {
    expect(outlineLayer(L, 'b1')).toEqual({
      id: 'buildings-outline',
      type: 'line',
      source: 'buildings',
      'source-layer': L,
      filter: selectedOutlineFilter('b1'),
      paint: { 'line-color': '#C9A8FF', 'line-width': 2.5 },
    });
  });

  it('matches nothing when no building is selected', () => {
    expect(outlineCasingLayer(L, null).filter).toEqual(selectedOutlineFilter(null));
    expect(outlineLayer(L, null).filter).toEqual(selectedOutlineFilter(null));
  });
});

describe('coverageLayer', () => {
  it('is a thin dashed slate line over the coverage source, a GeoJSON rectangle with no tile layer', () => {
    expect(coverageLayer()).toEqual({
      id: 'coverage-outline',
      type: 'line',
      source: 'coverage',
      paint: { 'line-color': '#6E8388', 'line-width': 1, 'line-dasharray': [2, 2] },
    });
  });
});

describe('hoverLayer', () => {
  it('is a thin dark teal line around the hovered building only', () => {
    expect(hoverLayer(L, 'b1')).toEqual({
      id: 'buildings-hover',
      type: 'line',
      source: 'buildings',
      'source-layer': L,
      filter: idFilter('b1'),
      paint: { 'line-color': '#1F3A42', 'line-width': 1.5 },
    });
  });

  it('matches nothing when no building is hovered', () => {
    expect(hoverLayer(L, null).filter).toEqual(idFilter(null));
  });

  it('uses the same building id test as the selection outline', () => {
    expect(idFilter('b1')).toEqual(selectedOutlineFilter('b1'));
    expect(idFilter(null)).toEqual(['==', ['get', 'id'], '']);
  });
});
