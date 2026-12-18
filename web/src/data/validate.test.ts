import type { Meta, Neighborhood } from './types';
import { isMeta, isNeighborhoods, isPlaceRows, isSearchRows, isTimelines } from './validate';

const meta: Meta = {
  area: 'san-francisco',
  registry_as_of: '2026-12-14',
  overture_release: '2026-11-18.0',
  first_year: 2014,
  last_year: 2026,
  building_count: 177000,
  tenant_count: 290000,
  bbox: [-122.514, 37.708, -122.357, 37.833],
  tiles: { file: 'buildings.pmtiles', layer: 'buildings', minzoom: 11, maxzoom: 16 },
  neighborhood_count: 41,
};

const neighborhood: Neighborhood = {
  slug: 'mission',
  name: 'Mission',
  bbox: [-122.43, 37.74, -122.4, 37.77],
  buildings: 5385,
  tenants: 24829,
  years: [
    { year: 2014, arrivals: 3, departures: 2, storefront_arrivals: 2, storefront_departures: 1 },
    { year: 2015, arrivals: 4, departures: 1, storefront_arrivals: 3, storefront_departures: 1 },
    { year: 2016, arrivals: 0, departures: 0, storefront_arrivals: 0, storefront_departures: 0 },
  ],
};

const without = <T extends object>(value: T, key: keyof T): Partial<T> => {
  const copy = { ...value };
  delete copy[key];
  return copy;
};

describe('isMeta', () => {
  it('accepts the whole-city fields: area, bbox, tiles and neighborhood_count', () => {
    expect(isMeta(meta)).toBe(true);
  });

  it('rejects a missing tiles or bbox', () => {
    expect(isMeta(without(meta, 'tiles'))).toBe(false);
    expect(isMeta(without(meta, 'bbox'))).toBe(false);
  });

  it('rejects a missing neighborhood_count', () => {
    expect(isMeta(without(meta, 'neighborhood_count'))).toBe(false);
  });

  describe('places', () => {
    const places = {
      file: 'places.json',
      count: 53211,
      min_confidence: 0.6,
      groups: ['Food & Drink', 'Shopping', 'Arts & Sights', 'Parks & Recreation', 'Everything else'],
    };

    it('accepts a bundle with no places, as every bundle from before M4b is', () => {
      expect(isMeta(meta)).toBe(true);
      expect(isMeta({ ...meta, places: undefined })).toBe(true);
    });

    it('accepts the places entry of the contract', () => {
      expect(isMeta({ ...meta, places })).toBe(true);
    });

    it('rejects a places entry that is not an object, or is null', () => {
      expect(isMeta({ ...meta, places: 'places.json' })).toBe(false);
      expect(isMeta({ ...meta, places: null })).toBe(false);
      expect(isMeta({ ...meta, places: [places] })).toBe(false);
    });

    it('rejects a places entry with a missing or mistyped field', () => {
      expect(isMeta({ ...meta, places: without(places, 'file') })).toBe(false);
      expect(isMeta({ ...meta, places: { ...places, file: 7 } })).toBe(false);
      expect(isMeta({ ...meta, places: without(places, 'count') })).toBe(false);
      expect(isMeta({ ...meta, places: { ...places, count: '53211' } })).toBe(false);
      expect(isMeta({ ...meta, places: without(places, 'min_confidence') })).toBe(false);
      expect(isMeta({ ...meta, places: { ...places, min_confidence: '0.6' } })).toBe(false);
      expect(isMeta({ ...meta, places: without(places, 'groups') })).toBe(false);
      expect(isMeta({ ...meta, places: { ...places, groups: 'Food & Drink' } })).toBe(false);
      expect(isMeta({ ...meta, places: { ...places, groups: ['Food & Drink', 2] } })).toBe(false);
    });
  });

  it('rejects a bbox that is not four numbers', () => {
    expect(isMeta({ ...meta, bbox: [-122.5, 37.7, -122.3] })).toBe(false);
    expect(isMeta({ ...meta, bbox: [-122.5, 37.7, -122.3, 'north'] })).toBe(false);
    expect(isMeta({ ...meta, bbox: 'everywhere' })).toBe(false);
  });

  it('rejects tiles without a file, a layer or zoom numbers', () => {
    expect(isMeta({ ...meta, tiles: without(meta.tiles, 'file') })).toBe(false);
    expect(isMeta({ ...meta, tiles: without(meta.tiles, 'layer') })).toBe(false);
    expect(isMeta({ ...meta, tiles: { ...meta.tiles, maxzoom: '16' } })).toBe(false);
    expect(isMeta({ ...meta, tiles: null })).toBe(false);
  });

  it('still rejects what it rejected before', () => {
    expect(isMeta(without(meta, 'last_year'))).toBe(false);
    expect(isMeta({ ...meta, first_year: 2027 })).toBe(false);
    expect(isMeta(null)).toBe(false);
  });
});

describe('isNeighborhoods', () => {
  it('accepts the contract shape: a list of neighborhoods, each with a row per year', () => {
    expect(isNeighborhoods([neighborhood])).toBe(true);
    expect(isNeighborhoods([neighborhood, { ...neighborhood, slug: 'soma', name: 'South of Market' }])).toBe(true);
    expect(isNeighborhoods([])).toBe(true);
  });

  it('rejects something that is not a list', () => {
    expect(isNeighborhoods({ mission: neighborhood })).toBe(false);
    expect(isNeighborhoods(null)).toBe(false);
  });

  it('rejects a neighborhood with a missing field', () => {
    for (const key of ['slug', 'name', 'bbox', 'buildings', 'tenants', 'years'] as const) {
      expect(isNeighborhoods([without(neighborhood, key)]), key).toBe(false);
    }
  });

  it('rejects a bbox that is not four numbers', () => {
    expect(isNeighborhoods([{ ...neighborhood, bbox: [0, 0, 1] }])).toBe(false);
  });

  it('rejects a missing year row', () => {
    const [first, , last] = neighborhood.years;
    expect(isNeighborhoods([{ ...neighborhood, years: [first, last] }])).toBe(false);
  });

  it('rejects year rows that are out of order or repeated', () => {
    const [first, second, third] = neighborhood.years;
    expect(isNeighborhoods([{ ...neighborhood, years: [second, first, third] }])).toBe(false);
    expect(isNeighborhoods([{ ...neighborhood, years: [first, first, second] }])).toBe(false);
  });

  it('rejects a year row with a missing or non-numeric count', () => {
    const [first, ...rest] = neighborhood.years;
    for (const key of ['arrivals', 'departures', 'storefront_arrivals', 'storefront_departures'] as const) {
      expect(isNeighborhoods([{ ...neighborhood, years: [without(first!, key), ...rest] }]), key).toBe(false);
      expect(isNeighborhoods([{ ...neighborhood, years: [{ ...first!, [key]: '3' }, ...rest] }]), key).toBe(false);
    }
  });
});

describe('isTimelines', () => {
  it('still accepts an object of tenant lists and rejects a list', () => {
    expect(isTimelines({ b1: [] })).toBe(true);
    expect(isTimelines([])).toBe(false);
  });
});

describe('isSearchRows', () => {
  const row = ['2534 MISSION ST San Francisco CA 94110', 'b1', 'mission', -122.4192, 37.7568];

  it('accepts a list of [label, id, nb, cx, cy] rows, and an empty list', () => {
    expect(isSearchRows([row, ['1 A ST', 'b2', 'soma', -122.4, 37.78]])).toBe(true);
    expect(isSearchRows([])).toBe(true);
  });

  it('rejects what is not a list', () => {
    expect(isSearchRows({ rows: [row] })).toBe(false);
    expect(isSearchRows(null)).toBe(false);
    expect(isSearchRows('2534 MISSION ST')).toBe(false);
  });

  it('rejects a row that is not five values of the right kinds', () => {
    expect(isSearchRows([row.slice(0, 4)])).toBe(false);
    expect(isSearchRows([[...row, 'extra']])).toBe(false);
    expect(isSearchRows([{ label: row[0] }])).toBe(false);
    expect(isSearchRows([[7, ...row.slice(1)]])).toBe(false);
    expect(isSearchRows([[row[0], 7, ...row.slice(2)]])).toBe(false);
    expect(isSearchRows([[...row.slice(0, 2), 7, ...row.slice(3)]])).toBe(false);
    expect(isSearchRows([[...row.slice(0, 3), '-122.4', row[4]]])).toBe(false);
    expect(isSearchRows([[...row.slice(0, 4), null]])).toBe(false);
    expect(isSearchRows([row, ['only a label']])).toBe(false);
  });
});

describe('isPlaceRows', () => {
  const full = [-122.4192, 37.7568, 0, 'Foreign Cinema', 'Restaurant', '2534 Mission St, San Francisco', '+14156247559', 'https://x.com'];
  const bare = [-122.41, 37.76, 4, 'Plain Place', null, null, null, null];

  it('accepts a list of [lon, lat, group, name, category, address, phone, website] rows, and an empty list', () => {
    expect(isPlaceRows([full, bare])).toBe(true);
    expect(isPlaceRows([])).toBe(true);
  });

  it('accepts every group from 0 to 4', () => {
    for (const group of [0, 1, 2, 3, 4]) expect(isPlaceRows([[-122.4, 37.7, group, 'A', null, null, null, null]]), String(group)).toBe(true);
  });

  it('rejects what is not a list', () => {
    expect(isPlaceRows({ rows: [full] })).toBe(false);
    expect(isPlaceRows(null)).toBe(false);
    expect(isPlaceRows('places')).toBe(false);
  });

  it('rejects a row that is not eight values', () => {
    expect(isPlaceRows([full.slice(0, 7)])).toBe(false);
    expect(isPlaceRows([[...full, 'extra']])).toBe(false);
    expect(isPlaceRows([[]])).toBe(false);
    expect(isPlaceRows([{ name: 'A' }])).toBe(false);
    expect(isPlaceRows([full, ['only a name']])).toBe(false);
  });

  it('rejects a group outside 0 to 4, or one that is not a whole number', () => {
    for (const group of [5, -1, 1.5, '0', null, Number.NaN]) {
      expect(isPlaceRows([[-122.4, 37.7, group, 'A', null, null, null, null]]), String(group)).toBe(false);
    }
  });

  it('rejects a name that is not a string', () => {
    for (const name of [7, null, undefined, ['A']]) {
      expect(isPlaceRows([[-122.4, 37.7, 0, name, null, null, null, null]]), String(name)).toBe(false);
    }
  });

  it('rejects a point that is not two numbers', () => {
    expect(isPlaceRows([['-122.4', 37.7, ...full.slice(2)]])).toBe(false);
    expect(isPlaceRows([[-122.4, null, ...full.slice(2)]])).toBe(false);
    expect(isPlaceRows([[Number.NaN, 37.7, ...full.slice(2)]])).toBe(false);
  });

  it('rejects a category, address, phone or website that is neither text nor null', () => {
    for (const index of [4, 5, 6, 7]) {
      for (const bad of [7, false, ['x'], undefined]) {
        const row = [...full];
        row[index] = bad as never;
        expect(isPlaceRows([row]), `${index} ${String(bad)}`).toBe(false);
      }
    }
  });
});
