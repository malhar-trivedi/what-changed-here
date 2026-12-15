import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BuildingCollection, Meta, Tenant, Timelines } from './types';
import { isBuildingCollection, isMeta, isTimelines } from './validate';

// The sample bundle in public/data stands in for the real one until it is swapped in.
// These checks follow docs/bundle-contract.md, so they also describe what the real bundle must satisfy.

const dataDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'data');
const read = (file: string): unknown => JSON.parse(readFileSync(join(dataDir, file), 'utf8'));

const meta = read('meta.json') as Meta;
const buildings = read('buildings.geojson') as BuildingCollection;
const timelines = read('timelines.json') as Timelines;

const features = buildings.features;
const allTenants = Object.values(timelines).flat();
const years = Array.from({ length: meta.last_year - meta.first_year + 1 }, (_, i) => meta.first_year + i);

function expectedCode(tenants: Tenant[], year: number): number {
  const counted = tenants.filter((tenant) => tenant.status !== 'closed_unknown');
  const arrival = counted.some((tenant) => tenant.start === year);
  const departure = counted.some((tenant) => tenant.end === year);
  return (arrival ? 1 : 0) + (departure ? 2 : 0);
}

describe('sample bundle', () => {
  it('has the shapes the app loads', () => {
    expect(isMeta(meta)).toBe(true);
    expect(isBuildingCollection(buildings)).toBe(true);
    expect(isTimelines(timelines)).toBe(true);
  });

  it('covers 2014 to 2026 with consistent counts', () => {
    expect(meta.first_year).toBe(2014);
    expect(meta.last_year).toBe(2026);
    expect(meta.building_count).toBe(features.length);
    expect(Object.keys(timelines)).toHaveLength(features.length);
    expect(meta.tenant_count).toBe(allTenants.length);
  });

  it('has at least 15 buildings near the Mission, sorted by id, keyed like the timelines', () => {
    expect(features.length).toBeGreaterThanOrEqual(15);
    const ids = features.map((feature) => feature.properties.id);
    expect(ids).toEqual([...ids].sort());
    expect([...Object.keys(timelines)].sort()).toEqual(ids);
    for (const feature of features) {
      const [lon, lat] = feature.geometry.coordinates.flat(feature.geometry.type === 'Polygon' ? 1 : 2)[0] as number[];
      expect(Math.abs((lon as number) + 122.4148)).toBeLessThan(0.01);
      expect(Math.abs((lat as number) - 37.7599)).toBeLessThan(0.01);
    }
  });

  it('gives every building a code for every year, equal to what its tenants imply', () => {
    for (const { properties } of features) {
      const tenants = timelines[properties.id] ?? [];
      expect(properties.n).toBe(tenants.length);
      for (const year of years) {
        expect(properties[`y${year}`], `${properties.id} ${year}`).toBe(expectedCode(tenants, year));
      }
    }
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

  it('sorts each timeline by start (null last), then name', () => {
    for (const tenants of Object.values(timelines)) {
      const keys = tenants.map((tenant) => [tenant.start ?? Infinity, tenant.name.toLowerCase()] as const);
      const sorted = [...keys].sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]));
      expect(keys).toEqual(sorted);
    }
  });

  it('has closed tenants with an end year and the other statuses without one', () => {
    for (const tenant of allTenants) {
      if (tenant.status === 'closed') expect(tenant.end).not.toBeNull();
      else expect(tenant.end).toBeNull();
    }
  });
});
