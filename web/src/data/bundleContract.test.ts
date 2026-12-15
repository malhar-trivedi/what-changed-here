import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contractViolations } from '../test/bundleContract';
import type { BuildingCollection, Meta, Tenant, Timelines } from './types';

// Rules that hold for ANY bundle that follows docs/bundle-contract.md, sample or real.
// Nothing here may depend on what the bundle contains (a year, a place, a particular building).

const dataDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'data');
const readJson = (file: string): unknown => JSON.parse(readFileSync(join(dataDir, file), 'utf8'));

describe('the bundle in public/data', () => {
  it('follows the bundle contract', () => {
    const violations = contractViolations({
      meta: readJson('meta.json'),
      buildings: readJson('buildings.geojson'),
      timelines: readJson('timelines.json'),
    });
    // Show the first few problems rather than thousands.
    expect(violations.slice(0, 20)).toEqual([]);
  });
});

// A tiny valid bundle, 2014 to 2016. Each test below breaks one thing in a copy.
type Bundle = { meta: Meta; buildings: BuildingCollection; timelines: Timelines };

const tenant = (overrides: Partial<Tenant>): Tenant => ({
  name: 'Tenant',
  address: '1 A ST San Francisco CA 94110',
  start: null,
  end: null,
  status: 'open',
  category: null,
  type: null,
  place: null,
  ...overrides,
});

const polygon = {
  type: 'Polygon' as const,
  coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]],
};

function validBundle(): Bundle {
  return {
    meta: {
      area: 'mission',
      registry_as_of: '2016-03-01',
      overture_release: '2016-02-01.0',
      first_year: 2014,
      last_year: 2016,
      building_count: 2,
      tenant_count: 4,
    },
    buildings: {
      type: 'FeatureCollection',
      features: [
        // 2014: A arrives. 2015: A departs and B arrives. 2016: nothing.
        { type: 'Feature', geometry: polygon, properties: { id: 'b1', n: 2, y2014: 1, y2015: 3, y2016: 0 } },
        // The administratively closed row never counts; the null start sorts last.
        { type: 'Feature', geometry: polygon, properties: { id: 'b2', n: 2, y2014: 0, y2015: 0, y2016: 0 } },
      ],
    },
    timelines: {
      b1: [
        tenant({ name: 'A', start: 2014, end: 2015, status: 'closed', category: 'cafe', type: 'Cafe' }),
        tenant({ name: 'B', start: 2015, status: 'open' }),
      ],
      b2: [
        tenant({ name: 'C', start: 2016, status: 'closed_unknown' }),
        tenant({ name: 'D', start: null, status: 'open' }),
      ],
    },
  };
}

function violationsAfter(mutate: (bundle: Bundle) => void): string[] {
  const bundle = validBundle();
  mutate(bundle);
  return contractViolations(bundle);
}

const feature = (bundle: Bundle, index: number) => bundle.buildings.features[index]!;

describe('contractViolations', () => {
  it('accepts a valid bundle, whatever years, places or sizes it holds', () => {
    expect(contractViolations(validBundle())).toEqual([]);
  });

  it('does not require tenants with the same start to be in name order', () => {
    const violations = violationsAfter((b) => {
      b.timelines.b1 = [
        tenant({ name: 'Zeta', start: 2014, end: 2015, status: 'closed' }),
        tenant({ name: 'Alpha', start: 2014, status: 'open' }),
      ];
      feature(b, 0).properties.y2014 = 1;
      feature(b, 0).properties.y2015 = 2;
    });
    expect(violations).toEqual([]);
  });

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

  it('rejects a first_year other than 2014', () => {
    expect(violationsAfter((b) => (b.meta.first_year = 2015))).toContainEqual(expect.stringContaining('first_year'));
  });

  it('rejects a last_year before first_year or different from the as-of year', () => {
    expect(violationsAfter((b) => (b.meta.last_year = 2013))).toContainEqual(expect.stringContaining('meta.json'));
    expect(violationsAfter((b) => (b.meta.registry_as_of = '2017-01-01'))).toContainEqual(
      expect.stringContaining('last_year'),
    );
  });

  it('rejects counts in meta.json that do not match the files', () => {
    expect(violationsAfter((b) => (b.meta.building_count = 3))).toContainEqual(
      expect.stringContaining('building_count'),
    );
    expect(violationsAfter((b) => (b.meta.tenant_count = 5))).toContainEqual(expect.stringContaining('tenant_count'));
  });

  it('rejects timeline keys that differ from the feature ids', () => {
    expect(violationsAfter((b) => (b.timelines.extra = []))).toContainEqual(expect.stringContaining('timeline'));
    expect(violationsAfter((b) => delete b.timelines.b2)).toContainEqual(expect.stringContaining('timeline'));
  });

  it('rejects duplicate building ids', () => {
    expect(violationsAfter((b) => (feature(b, 1).properties.id = 'b1'))).toContainEqual(
      expect.stringContaining('duplicate'),
    );
  });

  it('rejects an administratively closed tenant that has an end year', () => {
    expect(violationsAfter((b) => (b.timelines.b2![0]!.end = 2016))).toContainEqual(
      expect.stringContaining('closed_unknown'),
    );
  });

  it('rejects tenants that are not sorted by start with null last', () => {
    const swapped = violationsAfter((b) => b.timelines.b1!.reverse());
    expect(swapped).toContainEqual(expect.stringContaining('sorted'));
    const nullFirst = violationsAfter((b) => b.timelines.b2!.reverse());
    expect(nullFirst).toContainEqual(expect.stringContaining('sorted'));
  });

  it('accepts a tenant whose type is null or text', () => {
    expect(violationsAfter((b) => (b.timelines.b1![0]!.type = null))).toEqual([]);
    expect(violationsAfter((b) => (b.timelines.b1![1]!.type = 'Restaurant - under 1,000 sqft'))).toEqual([]);
  });

  it('rejects a tenant without a type key, or with a type that is not text or null', () => {
    expect(violationsAfter((b) => delete (b.timelines.b1![0] as Partial<Tenant>).type)).toContainEqual(
      expect.stringContaining('timelines.json'),
    );
    expect(violationsAfter((b) => ((b.timelines.b1![0] as { type: unknown }).type = 7))).toContainEqual(
      expect.stringContaining('timelines.json'),
    );
  });

  it('rejects a tenant with a missing key or an unknown status', () => {
    expect(violationsAfter((b) => delete (b.timelines.b1![0] as Partial<Tenant>).category)).toContainEqual(
      expect.stringContaining('timelines.json'),
    );
    expect(violationsAfter((b) => ((b.timelines.b1![0] as { status: string }).status = 'gone'))).toContainEqual(
      expect.stringContaining('timelines.json'),
    );
  });

  it('rejects a tenant year that is not an integer', () => {
    expect(violationsAfter((b) => (b.timelines.b1![1]!.start = 2015.5))).toContainEqual(
      expect.stringContaining('start'),
    );
  });

  it('rejects a file that has the wrong shape', () => {
    const bundle = validBundle();
    expect(contractViolations({ ...bundle, meta: { area: 'mission' } })).toContainEqual(
      expect.stringContaining('meta.json'),
    );
    expect(contractViolations({ ...bundle, buildings: [] })).toContainEqual(
      expect.stringContaining('buildings.geojson'),
    );
  });
});
