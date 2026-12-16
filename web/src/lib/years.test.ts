import { initialYear, storefrontYearProperty, yearProperty } from './years';
import type { Meta } from '../data/types';

const meta = (first_year: number, last_year: number): Meta => ({
  area: 'mission',
  registry_as_of: '2026-12-14',
  overture_release: '2026-11-18.0',
  first_year,
  last_year,
  building_count: 0,
  tenant_count: 0,
  bbox: [-122.43, 37.74, -122.4, 37.77],
  tiles: { file: 'buildings.pmtiles', layer: 'buildings', minzoom: 11, maxzoom: 16 },
  neighborhood_count: 0,
});

describe('yearProperty', () => {
  it('names the building property that holds the code for a year', () => {
    expect(yearProperty(2020)).toBe('y2020');
    expect(yearProperty(2014)).toBe('y2014');
  });
});

describe('storefrontYearProperty', () => {
  it('names the building property that holds the storefront-only code for a year', () => {
    expect(storefrontYearProperty(2020)).toBe('s2020');
    expect(storefrontYearProperty(2014)).toBe('s2014');
  });
});

describe('initialYear', () => {
  it('starts at 2020', () => {
    expect(initialYear(meta(2014, 2026))).toBe(2020);
  });

  it('is clamped to the last year when the data ends before 2020', () => {
    expect(initialYear(meta(2014, 2018))).toBe(2018);
  });

  it('is clamped to the first year when the data starts after 2020', () => {
    expect(initialYear(meta(2022, 2026))).toBe(2022);
  });
});
