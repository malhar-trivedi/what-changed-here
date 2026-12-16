// Test support: checks a data bundle against the rules of docs/bundle-contract.md.
// Everything here holds for any valid bundle (sample or real). It must never depend on
// what a bundle contains: a particular year, place, building or tenant count.

import { isBuildingCollection, isMeta, isTimelines } from '../data/validate';
import type { Tenant } from '../data/types';

export type RawBundle = { meta: unknown; buildings: unknown; timelines: unknown };

const FIRST_YEAR = 2014;
const GEOMETRY_TYPES = ['Polygon', 'MultiPolygon'];

/**
 * Year code from the contract: 1 arrivals only, 2 departures only, 3 both; administratively closed rows never count.
 * Pass only the storefront tenants to get the `s<year>` code.
 */
function expectedCode(tenants: readonly Tenant[], year: number): number {
  const counted = tenants.filter((tenant) => tenant.status !== 'closed_unknown');
  const arrival = counted.some((tenant) => tenant.start === year);
  const departure = counted.some((tenant) => tenant.end === year);
  return (arrival ? 1 : 0) + (departure ? 2 : 0);
}

/**
 * Every way the bundle breaks the contract, as readable messages. Empty means it is valid.
 * Shape problems (a missing key, last_year before first_year, a bad status) come back alone, first.
 */
export function contractViolations({ meta, buildings, timelines }: RawBundle): string[] {
  const shapeProblems: string[] = [];
  if (!isMeta(meta)) shapeProblems.push('meta.json does not have the expected shape');
  if (!isBuildingCollection(buildings)) shapeProblems.push('buildings.geojson does not have the expected shape');
  if (!isTimelines(timelines)) shapeProblems.push('timelines.json does not have the expected shape');
  if (!isMeta(meta) || !isBuildingCollection(buildings) || !isTimelines(timelines)) return shapeProblems;

  const problems: string[] = [];
  const features = buildings.features;
  const ids = features.map((feature) => feature.properties.id);
  const idSet = new Set(ids);
  const allTenants = Object.values(timelines).flat();

  // meta.json
  if (meta.first_year !== FIRST_YEAR) problems.push(`meta first_year is ${meta.first_year}, expected ${FIRST_YEAR}`);
  if (meta.last_year !== Number(meta.registry_as_of.slice(0, 4))) {
    problems.push(`meta last_year ${meta.last_year} is not the year of registry_as_of ${meta.registry_as_of}`);
  }
  if (meta.building_count !== features.length) {
    problems.push(`meta building_count ${meta.building_count} but buildings.geojson has ${features.length} features`);
  }
  if (meta.building_count !== Object.keys(timelines).length) {
    problems.push(`meta building_count ${meta.building_count} but timelines.json has ${Object.keys(timelines).length} keys`);
  }
  if (meta.tenant_count !== allTenants.length) {
    problems.push(`meta tenant_count ${meta.tenant_count} but timelines.json has ${allTenants.length} tenants`);
  }

  // ids and timeline keys
  if (idSet.size !== ids.length) problems.push('buildings.geojson has duplicate building ids');
  for (const id of ids) if (!(id in timelines)) problems.push(`${id}: no timeline`);
  for (const key of Object.keys(timelines)) if (!idSet.has(key)) problems.push(`timeline ${key} has no building`);

  // each feature
  const years = Array.from({ length: meta.last_year - meta.first_year + 1 }, (_, i) => meta.first_year + i);
  // The storefront fields (tenant storefront and place_status, building ns and s<year>) arrived with M3. A bundle
  // from before has none of them and is valid; once a bundle has any of them it must have all of them.
  const hasStorefrontFields =
    allTenants.some((tenant) => 'storefront' in tenant || 'place_status' in tenant) ||
    features.some(({ properties }) => 'ns' in properties || years.some((year) => `s${year}` in properties));
  for (const { properties, geometry } of features) {
    const { id, n } = properties;
    const tenants = timelines[id] ?? [];
    if (!GEOMETRY_TYPES.includes(geometry.type)) problems.push(`${id}: geometry is ${geometry.type}`);
    if (!Number.isInteger(n)) problems.push(`${id}: n ${String(n)} is not an integer`);
    else if (n !== tenants.length) problems.push(`${id}: n ${n} but the timeline has ${tenants.length} tenants`);
    for (const year of years) {
      const code: unknown = properties[`y${year}`];
      if (typeof code !== 'number' || !Number.isInteger(code) || code < 0 || code > 3) {
        problems.push(`${id}: y${year} is ${String(code)}, expected an integer 0 to 3`);
      } else if (code !== expectedCode(tenants, year)) {
        problems.push(`${id}: y${year} is ${code} but its tenants give ${expectedCode(tenants, year)}`);
      }
    }
    if (hasStorefrontFields) {
      const storefronts = tenants.filter((tenant) => tenant.storefront === true);
      const { ns } = properties;
      if (!Number.isInteger(ns)) problems.push(`${id}: ns ${String(ns)} is not an integer`);
      else if (ns !== storefronts.length) {
        problems.push(`${id}: ns ${String(ns)} but ${storefronts.length} of its tenants are storefronts`);
      }
      for (const year of years) {
        const code: unknown = properties[`s${year}`];
        if (typeof code !== 'number' || !Number.isInteger(code) || code < 0 || code > 3) {
          problems.push(`${id}: s${year} is ${String(code)}, expected an integer 0 to 3`);
          continue;
        }
        const expected = expectedCode(storefronts, year);
        if (code !== expected) problems.push(`${id}: s${year} is ${code} but its storefront tenants give ${expected}`);
        const allCode = properties[`y${year}`];
        if (typeof allCode === 'number' && (code & ~allCode) !== 0) {
          problems.push(`${id}: s${year} ${code} is not a subset of y${year} ${allCode}`);
        }
      }
    }
  }

  // each tenant list
  for (const [id, tenants] of Object.entries(timelines)) {
    tenants.forEach((tenant, index) => {
      for (const key of ['start', 'end'] as const) {
        const value = tenant[key];
        if (value !== null && !Number.isInteger(value)) problems.push(`${id}[${index}]: ${key} ${value} is not an integer`);
      }
      if (tenant.status === 'closed_unknown' && tenant.end !== null) {
        problems.push(`${id}[${index}]: closed_unknown tenant has end ${tenant.end}, expected null`);
      }
      if (!hasStorefrontFields) return;
      if (typeof tenant.storefront !== 'boolean') {
        problems.push(`${id}[${index}]: storefront ${String(tenant.storefront)} is not true or false`);
      }
      if (!('place_status' in tenant)) problems.push(`${id}[${index}]: place_status is missing`);
      // A row linked to an Overture place is always a storefront, and only a linked row has a place status.
      if (tenant.place !== null && tenant.storefront === false) {
        problems.push(`${id}[${index}]: linked to a place but storefront is false`);
      }
      if (tenant.place === null && tenant.place_status != null) {
        problems.push(`${id}[${index}]: place_status ${tenant.place_status} but no place`);
      }
    });
    // Sorted by start ascending, null last. Ties (name, uniqueid) are the pipeline's business.
    for (let i = 1; i < tenants.length; i += 1) {
      const before = tenants[i - 1]?.start ?? Infinity;
      const after = tenants[i]?.start ?? Infinity;
      if (before > after) {
        problems.push(`${id}: tenants are not sorted by start (null last) at position ${i}`);
        break;
      }
    }
  }

  return problems;
}
