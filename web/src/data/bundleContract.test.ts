import { closeSync, existsSync, openSync, readSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contractViolations, readBundleDir } from '../test/bundleContract';
import type { PlaceRow } from '../lib/places';
import type { BuildingFeature, Meta, Neighborhood, Tenant, Timelines } from './types';

// Rules that hold for ANY bundle that follows docs/bundle-contract.md (Layout, M4: whole city), sample or real.
// Nothing here may depend on what the bundle contains (a year, a place, a particular building).

const dataDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'data');

// web/public/data keeps the old single-file layout (buildings.geojson, timelines.json) until the whole-city bundle
// is published into it; only the new layout has a neighborhoods.json.
const hasWholeCityLayout = existsSync(join(dataDir, 'neighborhoods.json'));

describe.skipIf(!hasWholeCityLayout)(
  'the bundle in public/data (skipped while it has no neighborhoods.json, that is the old single-file layout)',
  () => {
    it('follows the bundle contract', () => {
      // buildings.geojsonl is not served, so the checks that need the building features do not run here.
      // Show the first few problems rather than thousands.
      expect(contractViolations(readBundleDir(dataDir)).slice(0, 20)).toEqual([]);
    });

    it('has the pmtiles file the map streams, and it is a PMTiles archive', () => {
      const fd = openSync(join(dataDir, 'buildings.pmtiles'), 'r');
      const magic = Buffer.alloc(7);
      try {
        readSync(fd, magic, 0, 7, 0);
      } finally {
        closeSync(fd);
      }
      expect(magic.toString('latin1')).toBe('PMTiles');
    });
  },
);

// A tiny valid bundle, 2014 to 2016, with two neighborhoods of one building each. Each test below breaks one thing
// in a copy.
type Bundle = {
  meta: Meta;
  neighborhoods: Neighborhood[];
  timelines: Record<string, Timelines>;
  search: [string, string, string, number, number][];
  buildings: BuildingFeature[];
  /** places.json: a bundle has it exactly when `meta.places` says so. */
  places?: PlaceRow[];
};

const tenant = (overrides: Partial<Tenant>): Tenant => ({
  name: 'Tenant',
  address: '1 A ST San Francisco CA 94110',
  start: null,
  end: null,
  status: 'open',
  category: null,
  type: null,
  place: null,
  storefront: true,
  place_status: null,
  ...overrides,
});

const square = (west: number, south: number): BuildingFeature['geometry'] => ({
  type: 'Polygon',
  coordinates: [[[west, south], [west + 0.001, south], [west + 0.001, south + 0.001], [west, south + 0.001], [west, south]]],
});

function validBundle(): Bundle {
  // Alpha Hill: A (a storefront, 2014 to 2015) and B (not a storefront, arrives 2015).
  // Beta Bay: C (administratively closed, so it never counts) and D (no dates).
  const a = tenant({ name: 'A', start: 2014, end: 2015, status: 'closed', category: 'cafe', type: 'Cafe', place: 'p1', place_status: 'permanently_closed' });
  const b = tenant({ name: 'B', start: 2015, status: 'open', storefront: false });
  const c = tenant({ name: 'C', address: '2 B ST San Francisco CA 94110', start: 2016, status: 'closed_unknown' });
  const d = tenant({ name: 'D', address: '2 B ST San Francisco CA 94110', start: null, status: 'open', storefront: false });
  const years = (counts: Record<number, [number, number, number, number]>) =>
    [2014, 2015, 2016].map((year) => {
      const [arrivals, departures, storefront_arrivals, storefront_departures] = counts[year] ?? [0, 0, 0, 0];
      return { year, arrivals, departures, storefront_arrivals, storefront_departures };
    });
  return {
    meta: {
      area: 'mission',
      registry_as_of: '2016-03-01',
      overture_release: '2016-02-01.0',
      first_year: 2014,
      last_year: 2016,
      building_count: 2,
      tenant_count: 4,
      bbox: [-122.42, 37.75, -122.409, 37.761],
      tiles: { file: 'buildings.pmtiles', layer: 'buildings', minzoom: 11, maxzoom: 16 },
      neighborhood_count: 2,
    },
    neighborhoods: [
      {
        slug: 'alpha-hill',
        name: 'Alpha Hill',
        bbox: [-122.42, 37.76, -122.419, 37.761],
        buildings: 1,
        tenants: 2,
        years: years({ 2014: [1, 0, 1, 0], 2015: [1, 1, 0, 1] }),
      },
      {
        slug: 'beta-bay',
        name: 'Beta Bay',
        bbox: [-122.41, 37.75, -122.409, 37.751],
        buildings: 1,
        tenants: 2,
        years: years({}),
      },
    ],
    timelines: { 'alpha-hill': { b1: [a, b] }, 'beta-bay': { b2: [c, d] } },
    search: [
      ['1 A ST San Francisco CA 94110', 'b1', 'alpha-hill', -122.4195, 37.7605],
      ['2 B ST San Francisco CA 94110', 'b2', 'beta-bay', -122.4095, 37.7505],
    ],
    buildings: [
      {
        type: 'Feature',
        geometry: square(-122.42, 37.76),
        // 2014: A arrives. 2015: A departs and B arrives. 2016: nothing. Only A is a storefront.
        properties: { id: 'b1', n: 2, y2014: 1, y2015: 3, y2016: 0, ns: 1, s2014: 1, s2015: 2, s2016: 0, nb: 'alpha-hill', cx: -122.4195, cy: 37.7605 },
      },
      {
        type: 'Feature',
        geometry: square(-122.41, 37.75),
        properties: { id: 'b2', n: 2, y2014: 0, y2015: 0, y2016: 0, ns: 1, s2014: 0, s2015: 0, s2016: 0, nb: 'beta-bay', cx: -122.4095, cy: 37.7505 },
      },
    ],
  };
}

const PLACE_GROUP_NAMES = ['Food & Drink', 'Shopping', 'Arts & Sights', 'Parks & Recreation', 'Everything else'];

/** The rows of a valid places.json: sorted by group, then name (case-insensitive), lon, lat. */
const validPlaces = (): PlaceRow[] => [
  [-122.4192, 37.7568, 0, 'Foreign Cinema', 'Indian Restaurant', '2534 Mission St, San Francisco', '+14156247559', 'https://x.example.com'],
  [-122.4191, 37.7569, 0, 'zeta bar', null, null, null, null],
  [-122.4141, 37.7623, 1, 'Corner Store', 'Convenience Store', null, '+442071234567', 'x.example.com/a'],
  [-122.4141, 37.7624, 3, 'Dolores Park', 'Park', '19th St, San Francisco', null, null],
];

/** Adds places.json and meta.places to a bundle, as a bundle that has places is. */
function withPlaces(bundle: Bundle, rows: PlaceRow[] = validPlaces()): Bundle {
  bundle.places = rows;
  bundle.meta.places = { file: 'places.json', count: rows.length, min_confidence: 0.6, groups: [...PLACE_GROUP_NAMES] };
  return bundle;
}

/** The violations after `mutate` has broken a copy of the valid bundle; `withoutBuildings` is the bundle as served. */
function violationsAfter(mutate: (bundle: Bundle) => void, { withoutBuildings = false } = {}): string[] {
  const bundle = validBundle();
  mutate(bundle);
  const { buildings: _buildings, ...served } = bundle;
  return contractViolations(withoutBuildings ? served : bundle);
}

const feature = (bundle: Bundle, index: number) => bundle.buildings[index]!;
const alpha = (bundle: Bundle) => bundle.neighborhoods[0]!;
const beta = (bundle: Bundle) => bundle.neighborhoods[1]!;

describe('contractViolations', () => {
  it('accepts a valid bundle, whatever years, places or sizes it holds', () => {
    expect(contractViolations(validBundle())).toEqual([]);
  });

  it('accepts a bundle without the building features, as the served one is', () => {
    expect(violationsAfter(() => {}, { withoutBuildings: true })).toEqual([]);
  });

  it('does not require tenants with the same start to be in name order', () => {
    const violations = violationsAfter((b) => {
      b.timelines['alpha-hill']!.b1 = [
        tenant({ name: 'Zeta', start: 2014, end: 2015, status: 'closed', storefront: true }),
        tenant({ name: 'Alpha', start: 2014, status: 'open', storefront: false }),
      ];
      // Both arrive in 2014 and Zeta leaves in 2015; only Zeta is a storefront.
      Object.assign(feature(b, 0).properties, { y2014: 1, y2015: 2, s2014: 1, s2015: 2 });
      Object.assign(alpha(b).years[0]!, { arrivals: 2, storefront_arrivals: 1 });
      Object.assign(alpha(b).years[1]!, { arrivals: 0, storefront_arrivals: 0 });
    });
    expect(violations).toEqual([]);
  });

  describe('the shape of each file', () => {
    it('rejects a file that has the wrong shape, naming it', () => {
      const bundle = validBundle();
      expect(contractViolations({ ...bundle, meta: { area: 'mission' } })).toContainEqual(
        expect.stringContaining('meta.json'),
      );
      expect(contractViolations({ ...bundle, neighborhoods: {} })).toContainEqual(
        expect.stringContaining('neighborhoods.json'),
      );
      expect(contractViolations({ ...bundle, timelines: { ...bundle.timelines, 'beta-bay': [] } })).toContainEqual(
        expect.stringContaining('timelines/beta-bay.json'),
      );
      expect(contractViolations({ ...bundle, search: [['only a label']] })).toContainEqual(
        expect.stringContaining('search.json'),
      );
      expect(contractViolations({ ...bundle, buildings: [{ type: 'Feature' }] })).toContainEqual(
        expect.stringContaining('buildings.geojsonl'),
      );
    });

    it('rejects a tenant with a missing key or an unknown status', () => {
      expect(violationsAfter((b) => delete (b.timelines['alpha-hill']!.b1![0] as Partial<Tenant>).category)).toContainEqual(
        expect.stringContaining('timelines/alpha-hill.json'),
      );
      expect(violationsAfter((b) => ((b.timelines['alpha-hill']!.b1![0] as { status: string }).status = 'gone'))).toContainEqual(
        expect.stringContaining('timelines/alpha-hill.json'),
      );
    });

    it('rejects a tenant without a type key, or with a type that is not text or null', () => {
      expect(violationsAfter((b) => delete (b.timelines['alpha-hill']!.b1![0] as Partial<Tenant>).type)).toContainEqual(
        expect.stringContaining('timelines/alpha-hill.json'),
      );
      expect(violationsAfter((b) => ((b.timelines['alpha-hill']!.b1![0] as { type: unknown }).type = 7))).toContainEqual(
        expect.stringContaining('timelines/alpha-hill.json'),
      );
    });

    it('accepts a tenant whose type is null or text', () => {
      expect(violationsAfter((b) => (b.timelines['alpha-hill']!.b1![0]!.type = null))).toEqual([]);
      expect(violationsAfter((b) => (b.timelines['alpha-hill']!.b1![1]!.type = 'Restaurant - under 1,000 sqft'))).toEqual([]);
    });
  });

  describe('meta.json', () => {
    it('rejects a first_year other than 2014', () => {
      expect(violationsAfter((b) => (b.meta.first_year = 2015))).toContainEqual(expect.stringContaining('first_year'));
    });

    it('rejects a last_year before first_year or different from the as-of year', () => {
      expect(violationsAfter((b) => (b.meta.last_year = 2013))).toContainEqual(expect.stringContaining('meta.json'));
      expect(violationsAfter((b) => (b.meta.registry_as_of = '2017-01-01'))).toContainEqual(
        expect.stringContaining('last_year'),
      );
    });

    it('rejects an area that is neither mission nor san-francisco', () => {
      expect(violationsAfter((b) => (b.meta.area = 'sunset'))).toContainEqual(expect.stringContaining('area'));
      expect(violationsAfter((b) => (b.meta.area = 'san-francisco'))).toEqual([]);
    });

    it('rejects tiles that are not the ones the contract names', () => {
      expect(violationsAfter((b) => (b.meta.tiles.maxzoom = 14))).toContainEqual(expect.stringContaining('tiles'));
      // The tiles start at zoom 11, where the city opens; the first plan said 12.
      expect(violationsAfter((b) => (b.meta.tiles.minzoom = 12))).toContainEqual(expect.stringContaining('tiles'));
      expect(violationsAfter((b) => (b.meta.tiles.file = 'sf.pmtiles'))).toContainEqual(expect.stringContaining('tiles'));
    });

    it('rejects a bbox that is not west, south, east, north', () => {
      expect(violationsAfter((b) => (b.meta.bbox = [-122.409, 37.761, -122.42, 37.75]))).toContainEqual(
        expect.stringContaining('meta bbox'),
      );
    });

    it('rejects counts in meta.json that do not match the files', () => {
      expect(violationsAfter((b) => (b.meta.building_count = 3))).toContainEqual(
        expect.stringContaining('building_count'),
      );
      expect(violationsAfter((b) => (b.meta.tenant_count = 5))).toContainEqual(expect.stringContaining('tenant_count'));
      expect(violationsAfter((b) => (b.meta.neighborhood_count = 3))).toContainEqual(
        expect.stringContaining('neighborhood_count'),
      );
    });

    it('checks building_count against the timelines even without the building features', () => {
      expect(violationsAfter((b) => (b.meta.building_count = 3), { withoutBuildings: true })).toContainEqual(
        expect.stringContaining('building_count'),
      );
    });

    it('rejects a meta bbox that is not the bounds of the buildings, when it can tell', () => {
      expect(violationsAfter((b) => (b.meta.bbox = [-122.43, 37.75, -122.409, 37.761]))).toContainEqual(
        expect.stringContaining('meta bbox is not the bounds'),
      );
    });
  });

  describe('neighborhoods.json', () => {
    it('rejects a slug that is not the slug of the name', () => {
      expect(violationsAfter((b) => (alpha(b).name = 'Alpha/Hill Heights'))).toContainEqual(
        expect.stringContaining('alpha-hill: slug is not the slug of its name'),
      );
      // A slash and spaces become one dash each, with none at either end.
      expect(violationsAfter((b) => (alpha(b).name = ' Alpha  Hill '))).toEqual([]);
    });

    it('rejects neighborhoods that are not sorted by name', () => {
      expect(violationsAfter((b) => b.neighborhoods.reverse())).toContainEqual(expect.stringContaining('not sorted by name'));
    });

    it('rejects a neighborhood without a timelines file, and a timelines file without a neighborhood', () => {
      expect(violationsAfter((b) => delete b.timelines['beta-bay'])).toContainEqual(
        expect.stringContaining('no timelines/beta-bay.json'),
      );
      expect(violationsAfter((b) => (b.timelines.extra = {}))).toContainEqual(
        expect.stringContaining('timelines/extra.json: no neighborhood'),
      );
    });

    it('rejects a slug that appears twice', () => {
      expect(violationsAfter((b) => (beta(b).slug = 'alpha-hill'))).toContainEqual(expect.stringContaining('appears twice'));
    });

    it('rejects buildings and tenants counts that differ from the timelines', () => {
      expect(violationsAfter((b) => (alpha(b).buildings = 2))).toContainEqual(expect.stringContaining('buildings 2'));
      expect(violationsAfter((b) => (alpha(b).tenants = 3))).toContainEqual(expect.stringContaining('tenants 3'));
    });

    it('rejects a year count that does not follow from the tenants', () => {
      expect(violationsAfter((b) => (alpha(b).years[0]!.arrivals = 2))).toContainEqual(
        expect.stringContaining('alpha-hill: 2014 arrivals is 2 but its tenants give 1'),
      );
      expect(violationsAfter((b) => (alpha(b).years[1]!.departures = 0))).toContainEqual(
        expect.stringContaining('2015 departures'),
      );
    });

    it('rejects a storefront count that counts a tenant that is not a storefront', () => {
      // B arrives in 2015 and is not a storefront.
      expect(violationsAfter((b) => (alpha(b).years[1]!.storefront_arrivals = 1))).toContainEqual(
        expect.stringContaining('2015 storefront_arrivals is 1 but its tenants give 0'),
      );
    });

    it('counts an administratively closed tenant for neither arrivals nor departures', () => {
      // C is closed_unknown and starts in 2016.
      expect(violationsAfter((b) => (beta(b).years[2]!.arrivals = 1))).toContainEqual(
        expect.stringContaining('beta-bay: 2016 arrivals is 1 but its tenants give 0'),
      );
    });

    it('rejects year rows that do not run from first_year to last_year', () => {
      expect(violationsAfter((b) => alpha(b).years.pop())).toContainEqual(expect.stringContaining('years run 2014 to 2015'));
      expect(violationsAfter((b) => alpha(b).years.shift())).toContainEqual(expect.stringContaining('years run 2015 to 2016'));
    });

    it('rejects a year row that is missing in the middle', () => {
      expect(violationsAfter((b) => alpha(b).years.splice(1, 1))).toContainEqual(expect.stringContaining('neighborhoods.json'));
    });

    it('rejects a bbox outside the bbox of the whole city', () => {
      expect(violationsAfter((b) => (alpha(b).bbox = [-122.43, 37.76, -122.419, 37.761]))).toContainEqual(
        expect.stringContaining('alpha-hill: bbox is not inside meta bbox'),
      );
    });

    it('rejects a bbox that is not the bounds of its buildings, when it can tell', () => {
      expect(violationsAfter((b) => (alpha(b).bbox = [-122.4195, 37.76, -122.419, 37.761]))).toContainEqual(
        expect.stringContaining('alpha-hill: bbox is not the bounds of its buildings'),
      );
      expect(violationsAfter((b) => (alpha(b).bbox = [-122.4195, 37.76, -122.419, 37.761]), { withoutBuildings: true })).toEqual([]);
    });
  });

  describe('which neighborhood holds each building', () => {
    it('rejects a building that two neighborhoods both hold', () => {
      expect(violationsAfter((b) => (b.timelines['beta-bay']!.b1 = b.timelines['alpha-hill']!.b1!))).toContainEqual(
        expect.stringContaining('b1: in timelines/alpha-hill.json and timelines/beta-bay.json'),
      );
    });

    it('rejects a feature with no timeline, and a timeline with no feature', () => {
      expect(violationsAfter((b) => (feature(b, 1).properties.id = 'b3'))).toEqual(
        expect.arrayContaining([expect.stringContaining('b3: no timeline'), expect.stringContaining('timeline b2 has no building')]),
      );
    });

    it('rejects duplicate building ids', () => {
      expect(violationsAfter((b) => (feature(b, 1).properties.id = 'b1'))).toContainEqual(
        expect.stringContaining('duplicate'),
      );
    });

    it('rejects a feature whose nb is not the neighborhood its timeline is in', () => {
      expect(violationsAfter((b) => (feature(b, 0).properties.nb = 'beta-bay'))).toContainEqual(
        expect.stringContaining('b1: nb is beta-bay but its timeline is in timelines/alpha-hill.json'),
      );
    });
  });

  describe('the building features', () => {
    it('rejects a year code that does not follow from the tenants', () => {
      expect(violationsAfter((b) => (feature(b, 0).properties.y2015 = 1))).toContainEqual(
        expect.stringContaining('y2015'),
      );
    });

    it('rejects a year code outside 0..3', () => {
      expect(violationsAfter((b) => (feature(b, 1).properties.y2016 = 4))).toContainEqual(
        expect.stringContaining('y2016'),
      );
    });

    it('rejects a feature missing a year property', () => {
      expect(violationsAfter((b) => delete feature(b, 0).properties.y2015)).toContainEqual(
        expect.stringContaining('y2015'),
      );
    });

    it('rejects n that is not an integer or differs from the timeline length', () => {
      expect(violationsAfter((b) => (feature(b, 0).properties.n = 3))).toContainEqual(expect.stringContaining('b1: n 3'));
      expect(violationsAfter((b) => (feature(b, 0).properties.n = 2.5))).toContainEqual(
        expect.stringContaining('b1: n 2.5'),
      );
    });

    it('rejects a storefront code that does not follow from the storefront tenants', () => {
      // 3 is what all the tenants give for 2015, not what the storefront ones give.
      expect(violationsAfter((b) => (feature(b, 0).properties.s2015 = 3))).toContainEqual(
        expect.stringContaining('s2015 is 3 but its storefront tenants give 2'),
      );
    });

    it('rejects a storefront code outside 0..3', () => {
      expect(violationsAfter((b) => (feature(b, 1).properties.s2016 = 4))).toContainEqual(
        expect.stringContaining('s2016'),
      );
    });

    it('rejects a storefront code with a bit the all-registrations code lacks', () => {
      expect(violationsAfter((b) => (feature(b, 0).properties.s2016 = 1))).toContainEqual(
        expect.stringContaining('subset'),
      );
    });

    it('rejects ns that is not the number of storefront tenants', () => {
      expect(violationsAfter((b) => (feature(b, 0).properties.ns = 2))).toContainEqual(
        expect.stringContaining('b1: ns 2 but 1 of its tenants are storefronts'),
      );
      expect(violationsAfter((b) => (feature(b, 0).properties.ns = 0.5))).toContainEqual(expect.stringContaining('ns'));
    });

    it('rejects a feature that lacks ns or a storefront code', () => {
      expect(violationsAfter((b) => delete (feature(b, 1).properties as Partial<BuildingFeature['properties']>).ns)).toContainEqual(
        expect.stringContaining('b2: ns'),
      );
      expect(violationsAfter((b) => delete feature(b, 1).properties.s2015)).toContainEqual(
        expect.stringContaining('b2: s2015'),
      );
    });

    it('rejects cx and cy that are not the center of the bounding box', () => {
      expect(violationsAfter((b) => (feature(b, 0).properties.cx = -122.4))).toContainEqual(expect.stringContaining('b1: cx'));
      expect(violationsAfter((b) => (feature(b, 0).properties.cy = 37.7))).toContainEqual(expect.stringContaining('b1: cy'));
    });

    it('takes the center of a multipolygon from all its parts', () => {
      const violations = violationsAfter((b) => {
        const { coordinates } = square(-122.42, 37.76) as { coordinates: number[][][] };
        const second = square(-122.419, 37.76) as { coordinates: number[][][] };
        feature(b, 0).geometry = { type: 'MultiPolygon', coordinates: [coordinates, second.coordinates] } as BuildingFeature['geometry'];
        feature(b, 0).properties.cx = -122.4190;
        Object.assign(alpha(b), { bbox: [-122.42, 37.76, -122.418, 37.761] });
        b.meta.bbox = [-122.42, 37.75, -122.409, 37.761];
        b.search[0]![3] = -122.419;
      });
      expect(violations).toEqual([]);
    });

    it('rejects a geometry that is not a polygon or multipolygon', () => {
      expect(violationsAfter((b) => ((feature(b, 0).geometry as { type: string }).type = 'Point'))).toContainEqual(
        expect.stringContaining('b1: geometry is Point'),
      );
    });
  });

  describe('the tenants', () => {
    it('rejects an administratively closed tenant that has an end year', () => {
      expect(violationsAfter((b) => (b.timelines['beta-bay']!.b2![0]!.end = 2016))).toContainEqual(
        expect.stringContaining('closed_unknown'),
      );
    });

    it('rejects tenants that are not sorted by start with null last', () => {
      const swapped = violationsAfter((b) => b.timelines['alpha-hill']!.b1!.reverse());
      expect(swapped).toContainEqual(expect.stringContaining('sorted'));
      const nullFirst = violationsAfter((b) => b.timelines['beta-bay']!.b2!.reverse());
      expect(nullFirst).toContainEqual(expect.stringContaining('sorted'));
    });

    it('rejects building ids that are not sorted within a timelines file', () => {
      const violations = violationsAfter((b) => {
        b.timelines['alpha-hill'] = { b1: b.timelines['alpha-hill']!.b1!, a0: [] };
      });
      expect(violations).toContainEqual(expect.stringContaining('timelines/alpha-hill.json: building ids are not sorted'));
    });

    it('rejects a tenant year that is not an integer', () => {
      expect(violationsAfter((b) => (b.timelines['alpha-hill']!.b1![1]!.start = 2015.5))).toContainEqual(
        expect.stringContaining('start'),
      );
    });

    it('rejects a storefront that is not true or false, and a place_status that is not a known status', () => {
      expect(
        violationsAfter((b) => ((b.timelines['alpha-hill']!.b1![0] as { storefront: unknown }).storefront = 'yes')),
      ).toContainEqual(expect.stringContaining('timelines/alpha-hill.json'));
      expect(
        violationsAfter((b) => ((b.timelines['alpha-hill']!.b1![0] as { place_status: unknown }).place_status = 'closed')),
      ).toContainEqual(expect.stringContaining('timelines/alpha-hill.json'));
    });

    it('rejects a tenant without the storefront or place_status key', () => {
      expect(violationsAfter((b) => delete b.timelines['beta-bay']!.b2![0]!.storefront)).toContainEqual(
        expect.stringContaining('b2[0]: storefront'),
      );
      expect(violationsAfter((b) => delete b.timelines['beta-bay']!.b2![1]!.place_status)).toContainEqual(
        expect.stringContaining('b2[1]: place_status'),
      );
    });

    it('rejects a tenant linked to a place that is marked as not a storefront', () => {
      expect(violationsAfter((b) => (b.timelines['alpha-hill']!.b1![0]!.storefront = false))).toContainEqual(
        expect.stringContaining('b1[0]: linked to a place but storefront is false'),
      );
    });

    it('rejects a place_status on a tenant that is not linked to a place', () => {
      expect(violationsAfter((b) => (b.timelines['alpha-hill']!.b1![1]!.place_status = 'open'))).toContainEqual(
        expect.stringContaining('b1[1]: place_status open but no place'),
      );
    });
  });

  describe('places.json', () => {
    const placesViolationsAfter = (mutate: (bundle: Bundle) => void): string[] =>
      violationsAfter((b) => {
        withPlaces(b);
        mutate(b);
      });
    /** The violations after the rows of places.json have been replaced; meta.places.count follows. */
    const afterRows = (change: (rows: PlaceRow[]) => PlaceRow[]): string[] =>
      placesViolationsAfter((b) => {
        b.places = change(b.places!);
        b.meta.places!.count = b.places.length;
      });
    const row = (overrides: Partial<Record<number, unknown>> = {}): PlaceRow =>
      Object.assign([-122.4, 37.75, 4, 'Plain Place', null, null, null, null], overrides) as PlaceRow;

    it('accepts a bundle with places, and a bundle without (the bundle of M4 and before)', () => {
      expect(placesViolationsAfter(() => {})).toEqual([]);
      expect(violationsAfter(() => {})).toEqual([]);
    });

    it('accepts an empty places.json whose count is 0', () => {
      expect(afterRows(() => [])).toEqual([]);
    });

    it('checks places.json even without the building features', () => {
      expect(
        violationsAfter((b) => withPlaces(b, [row({ 3: ' padded ' })]), { withoutBuildings: true }),
      ).toContainEqual(expect.stringContaining('name'));
    });

    it('rejects meta.places without a places.json, and a places.json without meta.places', () => {
      expect(placesViolationsAfter((b) => delete b.places)).toContainEqual(expect.stringContaining('places.json'));
      expect(placesViolationsAfter((b) => delete b.meta.places)).toContainEqual(expect.stringContaining('meta.places'));
    });

    it('rejects a file that does not have the shape of rows, naming it', () => {
      expect(placesViolationsAfter((b) => ((b as { places: unknown }).places = { rows: [] }))).toContainEqual(
        expect.stringContaining('places.json does not have the expected shape'),
      );
      expect(afterRows((rows) => [...rows, ['only a name'] as unknown as PlaceRow])).toContainEqual(
        expect.stringContaining('places.json does not have the expected shape'),
      );
      expect(afterRows(() => [row({ 2: 5 })])).toContainEqual(expect.stringContaining('places.json does not have the expected shape'));
    });

    it('rejects a meta.places entry that is not the one of the contract', () => {
      expect(placesViolationsAfter((b) => (b.meta.places!.file = 'poi.json'))).toContainEqual(expect.stringContaining('meta.places file'));
      expect(placesViolationsAfter((b) => (b.meta.places!.count = 5))).toContainEqual(expect.stringContaining('meta.places count'));
      expect(placesViolationsAfter((b) => (b.meta.places!.min_confidence = 0.5))).toContainEqual(
        expect.stringContaining('min_confidence'),
      );
      expect(placesViolationsAfter((b) => (b.meta.places!.groups = [...PLACE_GROUP_NAMES].reverse()))).toContainEqual(
        expect.stringContaining('meta.places groups'),
      );
      expect(placesViolationsAfter((b) => (b.meta.places!.groups = PLACE_GROUP_NAMES.slice(0, 4)))).toContainEqual(
        expect.stringContaining('meta.places groups'),
      );
    });

    it('rejects rows that are not sorted by group, then name without regard to case, then lon, then lat', () => {
      const [first, second, third, fourth] = validPlaces() as [PlaceRow, PlaceRow, PlaceRow, PlaceRow];
      expect(afterRows(() => [fourth, first, second, third])).toContainEqual(expect.stringContaining('not sorted'));
      expect(afterRows(() => [second, first, third, fourth])).toContainEqual(expect.stringContaining('not sorted'));
      expect(afterRows(() => [row({ 2: 1, 3: 'b' }), row({ 2: 1, 3: 'A' })])).toContainEqual(expect.stringContaining('not sorted'));
      expect(afterRows(() => [row({ 2: 1, 3: 'a', 0: -122.3 }), row({ 2: 1, 3: 'A', 0: -122.4 })])).toContainEqual(
        expect.stringContaining('not sorted'),
      );
      expect(afterRows(() => [row({ 2: 1, 3: 'a', 1: 37.8 }), row({ 2: 1, 3: 'A', 1: 37.7 })])).toContainEqual(
        expect.stringContaining('not sorted'),
      );
    });

    it('accepts two rows that are alike in every sorted field: the Overture id, which breaks the tie, is not written', () => {
      expect(afterRows(() => [row({ 3: 'Twin' }), row({ 3: 'Twin', 4: 'Cafe' })])).toEqual([]);
    });

    it('rejects a point with more than 6 decimals', () => {
      expect(afterRows(() => [row({ 0: -122.4000001 })])).toContainEqual(expect.stringContaining('6 decimals'));
      expect(afterRows(() => [row({ 1: 37.7500001 })])).toContainEqual(expect.stringContaining('6 decimals'));
      expect(afterRows(() => [row({ 0: -122.123456, 1: 37.1 })])).toEqual([]);
    });

    it('rejects a name that is blank or not trimmed', () => {
      expect(afterRows(() => [row({ 3: '' })])).toContainEqual(expect.stringContaining('name'));
      expect(afterRows(() => [row({ 3: '   ' })])).toContainEqual(expect.stringContaining('name'));
      expect(afterRows(() => [row({ 3: ' Padded' })])).toContainEqual(expect.stringContaining('name'));
      expect(afterRows(() => [row({ 3: 'Padded ' })])).toContainEqual(expect.stringContaining('name'));
    });

    it('rejects a category that is not words of capitalized letters (the Overture code with spaces), or is empty', () => {
      expect(afterRows(() => [row({ 4: 'indian_restaurant' })])).toContainEqual(expect.stringContaining('category'));
      expect(afterRows(() => [row({ 4: 'Indian restaurant' })])).toContainEqual(expect.stringContaining('category'));
      expect(afterRows(() => [row({ 4: '' })])).toContainEqual(expect.stringContaining('category'));
      expect(afterRows(() => [row({ 4: 'Indian Restaurant' })])).toEqual([]);
      expect(afterRows(() => [row({ 4: 'Atm' })])).toEqual([]);
    });

    it('rejects an address, a website or a phone that is empty or not trimmed: null says there is none', () => {
      expect(afterRows(() => [row({ 5: '' })])).toContainEqual(expect.stringContaining('address'));
      expect(afterRows(() => [row({ 5: ' 1 A St' })])).toContainEqual(expect.stringContaining('address'));
      expect(afterRows(() => [row({ 7: '' })])).toContainEqual(expect.stringContaining('website'));
      expect(afterRows(() => [row({ 7: 'x.com ' })])).toContainEqual(expect.stringContaining('website'));
      expect(afterRows(() => [row({ 6: '' })])).toContainEqual(expect.stringContaining('phone'));
    });

    it('accepts a website that is not a web address: it is the text Overture has, and the app decides what to link', () => {
      expect(afterRows(() => [row({ 7: 'javascript:alert(1)' })])).toEqual([]);
    });

    it('accepts a phone in any format Overture has: the real city data has (415) 681-1312, 415-771-1400 and +1311', () => {
      for (const phone of ['+14156247559', '+442071234567', '(415) 624-7559', '415-771-1400', '+1311']) {
        expect(afterRows(() => [row({ 6: phone })])).toEqual([]);
      }
    });

    it('rejects a phone that is not trimmed text: null says there is none', () => {
      expect(afterRows(() => [row({ 6: ' +14156247559' })])).toContainEqual(expect.stringContaining('phone'));
      expect(afterRows(() => [row({ 6: '   ' })])).toContainEqual(expect.stringContaining('phone'));
    });
  });

  describe('search.json', () => {
    it('rejects rows that are not sorted by label, case-insensitively, then id', () => {
      expect(violationsAfter((b) => b.search.reverse())).toContainEqual(expect.stringContaining('not sorted by label'));
      // Same label: the id decides.
      const sameLabel = violationsAfter((b) => {
        b.timelines['beta-bay']!.b2!.forEach((t) => (t.address = '1 A ST San Francisco CA 94110'));
        b.search[1]![0] = '1 A ST San Francisco CA 94110';
        b.search.reverse();
      });
      expect(sameLabel).toContainEqual(expect.stringContaining('not sorted by label'));
    });

    it('sorts the label without regard to case', () => {
      const violations = violationsAfter((b) => {
        // Case-insensitively 'a lower' comes before 'B UPPER'; by code point it would come after.
        b.timelines['alpha-hill']!.b1!.forEach((t) => (t.address = 'a lower ST'));
        b.timelines['beta-bay']!.b2!.forEach((t) => (t.address = 'B UPPER ST'));
        b.search = [
          ['a lower ST', 'b1', 'alpha-hill', -122.4195, 37.7605],
          ['B UPPER ST', 'b2', 'beta-bay', -122.4095, 37.7505],
        ];
      });
      expect(violations).toEqual([]);
    });

    it('rejects a building with an address that has no row, and a row for one with no address', () => {
      expect(violationsAfter((b) => b.search.pop())).toContainEqual(expect.stringContaining('b2: has an address but no search row'));
      expect(
        violationsAfter((b) => {
          b.timelines['beta-bay']!.b2!.forEach((t) => (t.address = ''));
        }),
      ).toContainEqual(expect.stringContaining('search row 1 (b2): label'));
    });

    it('accepts a building with no usable address that has no row', () => {
      expect(
        violationsAfter((b) => {
          b.timelines['beta-bay']!.b2!.forEach((t) => (t.address = '  '));
          b.search.pop();
        }),
      ).toEqual([]);
    });

    it('rejects a label that is not the building address', () => {
      expect(violationsAfter((b) => (b.search[0]![0] = '99 OTHER ST'))).toContainEqual(expect.stringContaining('label'));
    });

    it('takes the shortest address without a unit marker as the label', () => {
      const violations = violationsAfter((b) => {
        const [first, second] = b.timelines['alpha-hill']!.b1!;
        first!.address = '1 A ST #4 San Francisco CA 94110';
        second!.address = '1 A ST San Francisco CA 94110';
        b.search[0]![0] = '1 A ST San Francisco CA 94110';
      });
      expect(violations).toEqual([]);
    });

    it('rejects a row for a building that does not exist, and a building that has two rows', () => {
      expect(violationsAfter((b) => (b.search[1]![1] = 'b9'))).toContainEqual(expect.stringContaining('b9): no such building'));
      expect(
        violationsAfter((b) => {
          b.search[1] = [...b.search[0]!] as (typeof b.search)[number];
        }),
      ).toContainEqual(expect.stringContaining('building appears twice'));
    });

    it('rejects a row whose nb is not the neighborhood of the building', () => {
      expect(violationsAfter((b) => (b.search[0]![2] = 'beta-bay'))).toContainEqual(
        expect.stringContaining('nb is beta-bay but the building is in timelines/alpha-hill.json'),
      );
    });

    it('rejects a center that differs from the building, or lies outside its neighborhood', () => {
      expect(violationsAfter((b) => (b.search[0]![3] = -122.4196))).toContainEqual(expect.stringContaining('cx, cy differ'));
      expect(violationsAfter((b) => (b.search[0]![3] = -122.5), { withoutBuildings: true })).toContainEqual(
        expect.stringContaining('outside the bbox of alpha-hill'),
      );
    });
  });
});
