import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeSampleBundle } from '../../scripts/make-sample-data.mjs';
import { contractViolations, readBundleDir } from '../test/bundleContract';
import type { PlaceRow } from '../lib/places';
import type { BuildingFeature, Meta, Neighborhood, Timelines } from './types';

// What the sample generator promises. These checks are about the SAMPLE content, so they run on
// output the generator writes into a temp dir, never on web/public/data (which the real bundle replaces).

const tempDirs: string[] = [];
function generate(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wch-sample-'));
  tempDirs.push(dir);
  writeSampleBundle(dir);
  return dir;
}
const read = (dir: string, file: string): string => readFileSync(join(dir, file), 'utf8');
/** Every file the generator writes, as paths under the folder. */
const filesOf = (dir: string): string[] => [
  ...readdirSync(dir).filter((file) => file !== 'timelines'),
  ...readdirSync(join(dir, 'timelines')).map((file) => `timelines/${file}`),
];

afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

const dir = generate();
const bundle = readBundleDir(dir);
const meta = bundle.meta as Meta;
const neighborhoods = bundle.neighborhoods as Neighborhood[];
const timelinesBySlug = bundle.timelines as Record<string, Timelines>;
const timelines: Timelines = Object.assign({}, ...Object.values(timelinesBySlug));
const features = bundle.buildings as BuildingFeature[];
const years = Array.from({ length: meta.last_year - meta.first_year + 1 }, (_, i) => meta.first_year + i);

describe('sample data generator', () => {
  it('writes a bundle that follows the contract, building features included', () => {
    expect(features.length).toBeGreaterThan(0);
    expect(contractViolations(bundle).slice(0, 20)).toEqual([]);
  });

  it('writes the files of the whole-city layout and places.json, and no pmtiles file or old single files', () => {
    expect(filesOf(dir).sort()).toEqual([
      'buildings.geojsonl',
      'meta.json',
      'neighborhoods.json',
      'places.json',
      'search.json',
      ...Object.keys(timelinesBySlug).sort().map((slug) => `timelines/${slug}.json`),
    ].sort());
    expect(filesOf(dir)).not.toContain('buildings.geojson');
    expect(filesOf(dir)).not.toContain('timelines.json');
    expect(filesOf(dir)).not.toContain('buildings.pmtiles');
  });

  it('is deterministic', () => {
    const again = generate();
    expect(filesOf(again)).toEqual(filesOf(dir));
    for (const file of filesOf(dir)) expect(read(again, file), file).toBe(read(dir, file));
  });

  it('writes buildings.geojsonl as one feature per line', () => {
    const lines = read(dir, 'buildings.geojsonl').split('\n');
    expect(lines.pop()).toBe('');
    expect(lines).toHaveLength(meta.building_count);
    for (const line of lines) expect(JSON.parse(line)).toMatchObject({ type: 'Feature' });
  });

  it('has two neighborhoods, each with its own timelines file, and every building in exactly one', () => {
    expect(neighborhoods).toHaveLength(2);
    expect(meta.neighborhood_count).toBe(2);
    expect(Object.keys(timelinesBySlug).sort()).toEqual(neighborhoods.map(({ slug }) => slug).sort());
    const ids = Object.values(timelinesBySlug).flatMap((file) => Object.keys(file));
    expect(ids).toHaveLength(meta.building_count);
    expect(new Set(ids).size).toBe(ids.length);
    for (const { slug, buildings } of neighborhoods) {
      expect(buildings, slug).toBeGreaterThan(0);
      expect(Object.keys(timelinesBySlug[slug]!)).toHaveLength(buildings);
    }
  });

  it('has a neighborhood name whose slug needs more than lower-casing', () => {
    expect(neighborhoods.some(({ name, slug }) => slug !== name.toLowerCase().replaceAll(' ', '-'))).toBe(true);
  });

  it('gives every building its neighborhood slug and the center of its bounding box', () => {
    for (const { properties, geometry } of features) {
      expect(neighborhoods.map(({ slug }) => slug)).toContain(properties.nb);
      const ring = (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates).flatMap((polygon) => polygon.flat(1));
      const lons = ring.map(([lon]) => lon!);
      expect(properties.cx).toBeCloseTo((Math.min(...lons) + Math.max(...lons)) / 2, 6);
    }
  });

  it('writes a search row for every building with an address, and none for a building without', () => {
    const rows = JSON.parse(read(dir, 'search.json')) as [string, string, string, number, number][];
    const withoutAddress = Object.entries(timelines).filter(([, tenants]) => tenants.every(({ address }) => address === ''));
    expect(withoutAddress.length).toBeGreaterThan(0);
    expect(rows).toHaveLength(meta.building_count - withoutAddress.length);
    for (const [id] of withoutAddress) expect(rows.map((row) => row[1])).not.toContain(id);
  });

  it('has a building whose addresses are not all alike, so the label rule has something to choose from', () => {
    const mixed = Object.values(timelines).filter((tenants) => new Set(tenants.map(({ address }) => address)).size > 1);
    expect(mixed.length).toBeGreaterThan(0);
  });

  it('covers 2014 to 2026', () => {
    expect([meta.first_year, meta.last_year]).toEqual([2014, 2026]);
  });

  it('has at least 15 buildings, all near the Mission center', () => {
    expect(features.length).toBeGreaterThanOrEqual(15);
    for (const feature of features) {
      const { geometry } = feature;
      const ring = geometry.type === 'Polygon' ? geometry.coordinates[0] : geometry.coordinates[0]?.[0];
      const [lon, lat] = ring?.[0] as [number, number];
      expect(Math.abs(lon + 122.4148)).toBeLessThan(0.01);
      expect(Math.abs(lat - 37.7599)).toBeLessThan(0.01);
    }
  });

  it('includes a MultiPolygon building', () => {
    expect(features.some((feature) => feature.geometry.type === 'MultiPolygon')).toBe(true);
  });

  it('shows all four year codes', () => {
    const codes = new Set(features.flatMap(({ properties }) => years.map((year) => properties[`y${year}`])));
    expect([...codes].sort()).toEqual([0, 1, 2, 3]);
  });

  it('has a building with 60 tenants of every status, with and without start and category', () => {
    const big = Object.values(timelines).find((tenants) => tenants.length === 60);
    expect(big).toBeDefined();
    expect(new Set(big?.map((tenant) => tenant.status))).toEqual(new Set(['open', 'closed', 'closed_unknown']));
    expect(big?.some((tenant) => tenant.start === null)).toBe(true);
    expect(big?.some((tenant) => tenant.start !== null)).toBe(true);
    expect(big?.some((tenant) => tenant.category === null)).toBe(true);
    expect(big?.some((tenant) => tenant.category !== null)).toBe(true);
  });

  it('gives every tenant a type: humanized text, never a raw code, or null', () => {
    const tenants = Object.values(timelines).flat();
    for (const tenant of tenants) {
      expect(tenant).toHaveProperty('type');
      if (tenant.type === null) continue;
      expect(tenant.type).toMatch(/^[A-Z][^_]*$/);
    }
  });

  it('humanizes the category into the type when the tenant has a category', () => {
    const tenants = Object.values(timelines).flat();
    const withCategory = tenants.filter((tenant) => tenant.category !== null);
    expect(withCategory.length).toBeGreaterThan(0);
    for (const { category, type } of withCategory) {
      expect(type).toBe(`${category?.charAt(0).toUpperCase()}${category?.slice(1).replaceAll('_', ' ')}`);
    }
  });

  it('has tenants with no type, and tenants with a type but no category', () => {
    const tenants = Object.values(timelines).flat();
    expect(tenants.some((tenant) => tenant.type === null)).toBe(true);
    expect(tenants.some((tenant) => tenant.category === null && tenant.type !== null)).toBe(true);
  });

  it('has tenants with a blank address, and a building where none has one', () => {
    const lists = Object.values(timelines);
    expect(lists.some((tenants) => tenants[0]?.address === '' && tenants.some((t) => t.address !== ''))).toBe(true);
    expect(lists.some((tenants) => tenants.every((t) => t.address === ''))).toBe(true);
  });

  describe('storefront fields', () => {
    const tenants = Object.values(timelines).flat();

    it('gives every tenant a storefront flag and a place status', () => {
      for (const tenant of tenants) {
        expect(typeof tenant.storefront).toBe('boolean');
        expect(tenant).toHaveProperty('place_status');
      }
    });

    it('has storefronts and non-storefronts, and a building made only of non-storefronts', () => {
      expect(tenants.some((tenant) => tenant.storefront === true)).toBe(true);
      expect(tenants.some((tenant) => tenant.storefront === false)).toBe(true);
      expect(features.some((feature) => feature.properties.ns === 0)).toBe(true);
      expect(features.some((feature) => (feature.properties.ns ?? 0) > 0 && feature.properties.ns !== feature.properties.n)).toBe(true);
    });

    it('links a place to exactly the tenants that have a category, and never to a non-storefront', () => {
      for (const tenant of tenants) {
        expect(tenant.place !== null).toBe(tenant.category !== null);
        if (tenant.place !== null) expect(tenant.storefront).toBe(true);
      }
    });

    it('has an open tenant whose place is permanently closed, a closed one, an open place and a place without status', () => {
      const statuses = (status: string) => tenants.filter((tenant) => tenant.status === status);
      expect(statuses('open').some((tenant) => tenant.place_status === 'permanently_closed')).toBe(true);
      expect(statuses('closed').some((tenant) => tenant.place_status === 'permanently_closed')).toBe(true);
      expect(tenants.some((tenant) => tenant.place !== null && tenant.place_status === 'open')).toBe(true);
      expect(tenants.some((tenant) => tenant.place !== null && tenant.place_status === null)).toBe(true);
    });

    it('has years where the storefront code differs from the all-registrations code, and years where they agree', () => {
      const pairs = features.flatMap(({ properties }) =>
        years.map((year) => [properties[`s${year}`], properties[`y${year}`]] as const),
      );
      expect(pairs.some(([storefrontCode, code]) => storefrontCode !== code)).toBe(true);
      expect(pairs.some(([storefrontCode, code]) => storefrontCode === code && code !== 0)).toBe(true);
      // Every storefront code is one of the four, and none has a bit the all-registrations code lacks.
      for (const [storefrontCode, code] of pairs) {
        expect([0, 1, 2, 3]).toContain(storefrontCode);
        expect((storefrontCode ?? 0) & ~(code ?? 0)).toBe(0);
      }
    });
  });
});

describe('sample places', () => {
  const places = bundle.places as PlaceRow[];

  it('writes places.json, and meta.places names it and counts its rows', () => {
    expect(places.length).toBeGreaterThan(0);
    expect(meta.places).toEqual({
      file: 'places.json',
      count: places.length,
      min_confidence: 0.6,
      groups: ['Food & Drink', 'Shopping', 'Arts & Sights', 'Parks & Recreation', 'Everything else'],
    });
  });

  it('has enough places for the map to cluster them', () => {
    expect(places.length).toBeGreaterThanOrEqual(40);
  });

  it('has places in every group', () => {
    expect([...new Set(places.map(([, , group]) => group))].sort()).toEqual([0, 1, 2, 3, 4]);
  });

  it('puts every place in the Mission, near the buildings', () => {
    for (const [lon, lat, , name] of places) {
      expect(Math.abs(lon + 122.4148), name).toBeLessThan(0.02);
      expect(Math.abs(lat - 37.7599), name).toBeLessThan(0.02);
    }
  });

  it('has a place with every field, and places that lack a category, an address, a phone or a website', () => {
    expect(places.some((row) => row.slice(4).every((field) => field !== null))).toBe(true);
    for (const [index, field] of [[4, 'category'], [5, 'address'], [6, 'phone'], [7, 'website']] as const) {
      expect(
        places.some((row) => row[index] === null),
        field,
      ).toBe(true);
    }
  });

  it('has the awkward values the card must show as plain text: a website that is not a web address, HTML and quotes in a name and an address, a phone outside the US', () => {
    const websites = places.map(([, , , , , , , website]) => website).filter((website): website is string => website !== null);
    expect(websites.some((website) => website.startsWith('javascript:'))).toBe(true);
    expect(websites.some((website) => !/^[a-z][a-z0-9+.-]*:/i.test(website))).toBe(true);
    expect(places.some(([, , , name]) => /<[a-z]+>/.test(name) && name.includes('"'))).toBe(true);
    expect(places.some(([, , , , , address]) => address !== null && address.includes('"'))).toBe(true);
    expect(places.some(([, , , , , , phone]) => phone !== null && !phone.startsWith('+1'))).toBe(true);
  });
});
