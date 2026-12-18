// Test support: checks a data bundle against the rules of docs/bundle-contract.md (Layout, M4: whole city; and
// places.json, M4b).
// Everything here holds for any valid bundle (sample or real). It must never depend on
// what a bundle contains: a particular year, place, building or tenant count.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Bbox, BuildingFeature, Meta, Neighborhood, NeighborhoodYear, Tenant, Timelines } from '../data/types';
import { isMeta, isNeighborhoods, isPlaceRows, isTimelines } from '../data/validate';
import { PLACE_GROUPS, type PlaceRow } from '../lib/places';
import { buildingAddress } from '../lib/tenants';

/**
 * The parsed files of a bundle. `buildings` (the lines of buildings.geojsonl) is optional: it is the build's
 * intermediate and is not served, so the bundle in web/public/data has none, and the checks that need the
 * building features are skipped without it.
 */
export type RawBundle = {
  meta: unknown;
  neighborhoods: unknown;
  /** The parsed timelines/<slug>.json files, by slug. */
  timelines: Record<string, unknown>;
  search: unknown;
  /** The parsed places.json. A bundle has it exactly when `meta.places` says so (M4b); an older one has none. */
  places?: unknown;
  buildings?: readonly unknown[];
};

const FIRST_YEAR = 2014;
const GEOMETRY_TYPES = ['Polygon', 'MultiPolygon'];
const AREAS = ['mission', 'san-francisco'];
const TILES = { file: 'buildings.pmtiles', layer: 'buildings', minzoom: 11, maxzoom: 16 };
/** Coordinates are written with 6 decimals; this is the slack for comparing two of them. */
const EPSILON = 1e-6;

const slugify = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/**
 * Reads a bundle from a folder laid out as the contract says (what `make bundle` writes into build/bundle, or what
 * the sample generator writes), with `buildings.geojsonl` when the folder has it.
 */
export function readBundleDir(dir: string): RawBundle {
  const readJson = (file: string): unknown => JSON.parse(readFileSync(join(dir, file), 'utf8'));
  const timelines = Object.fromEntries(
    readdirSync(join(dir, 'timelines'))
      .filter((file) => file.endsWith('.json'))
      .map((file) => [file.slice(0, -'.json'.length), readJson(join('timelines', file))]),
  );
  const geojsonl = join(dir, 'buildings.geojsonl');
  const hasPlaces = existsSync(join(dir, 'places.json'));
  const buildings = existsSync(geojsonl)
    ? readFileSync(geojsonl, 'utf8')
        .split('\n')
        .filter((line) => line !== '')
        .map((line): unknown => JSON.parse(line))
    : undefined;
  return {
    meta: readJson('meta.json'),
    neighborhoods: readJson('neighborhoods.json'),
    timelines,
    search: readJson('search.json'),
    ...(hasPlaces ? { places: readJson('places.json') } : {}),
    ...(buildings ? { buildings } : {}),
  };
}

type Obj = Record<string, unknown>;
const isObject = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

type SearchRow = [label: string, id: string, nb: string, cx: number, cy: number];
const isSearchRow = (value: unknown): value is SearchRow =>
  Array.isArray(value) &&
  value.length === 5 &&
  typeof value[0] === 'string' &&
  typeof value[1] === 'string' &&
  typeof value[2] === 'string' &&
  isNumber(value[3]) &&
  isNumber(value[4]);

const isBuildingFeature = (value: unknown): value is BuildingFeature =>
  isObject(value) &&
  value.type === 'Feature' &&
  isObject(value.geometry) &&
  Array.isArray(value.geometry.coordinates) &&
  isObject(value.properties) &&
  typeof value.properties.id === 'string';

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

/** The counts of a neighborhood-year, recomputed from tenants with the contract's rules. */
function expectedCounts(tenants: readonly Tenant[], year: number): Omit<NeighborhoodYear, 'year'> {
  const counted = tenants.filter((tenant) => tenant.status !== 'closed_unknown');
  const storefronts = counted.filter((tenant) => tenant.storefront === true);
  return {
    arrivals: counted.filter((tenant) => tenant.start === year).length,
    departures: counted.filter((tenant) => tenant.end === year).length,
    storefront_arrivals: storefronts.filter((tenant) => tenant.start === year).length,
    storefront_departures: storefronts.filter((tenant) => tenant.end === year).length,
  };
}

/** West, south, east, north of every coordinate of a polygon or multipolygon; null for any other geometry. */
function geometryBounds(geometry: BuildingFeature['geometry']): Bbox | null {
  if (!GEOMETRY_TYPES.includes(geometry.type)) return null;
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  const positions = polygons.flatMap((polygon) => polygon.flat(1));
  const lons = positions.map(([lon]) => lon ?? NaN);
  const lats = positions.map(([, lat]) => lat ?? NaN);
  return [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
}

const unionBounds = (boxes: readonly Bbox[]): Bbox => [
  Math.min(...boxes.map(([west]) => west)),
  Math.min(...boxes.map(([, south]) => south)),
  Math.max(...boxes.map(([, , east]) => east)),
  Math.max(...boxes.map(([, , , north]) => north)),
];

const sameBbox = (a: Bbox, b: Bbox): boolean => a.every((value, index) => Math.abs(value - (b[index] ?? NaN)) <= EPSILON);
const inside = ([w, s, e, n]: Bbox, [west, south, east, north]: Bbox): boolean =>
  w >= west - EPSILON && s >= south - EPSILON && e <= east + EPSILON && n <= north + EPSILON;

/**
 * Every way the bundle breaks the contract, as readable messages. Empty means it is valid.
 * Shape problems (a missing key, last_year before first_year, a bad status) come back alone, first.
 */
export function contractViolations({ meta, neighborhoods, timelines: timelineFiles, search, places, buildings }: RawBundle): string[] {
  const shapeProblems: string[] = [];
  if (!isMeta(meta)) shapeProblems.push('meta.json does not have the expected shape');
  if (!isNeighborhoods(neighborhoods)) shapeProblems.push('neighborhoods.json does not have the expected shape');
  for (const [slug, file] of Object.entries(timelineFiles)) {
    if (!isTimelines(file)) shapeProblems.push(`timelines/${slug}.json does not have the expected shape`);
  }
  if (!Array.isArray(search) || !search.every(isSearchRow)) shapeProblems.push('search.json does not have the expected shape');
  if (places !== undefined && !isPlaceRows(places)) shapeProblems.push('places.json does not have the expected shape');
  if (buildings && !buildings.every(isBuildingFeature)) shapeProblems.push('buildings.geojsonl does not have the expected shape');
  if (shapeProblems.length > 0 || !isMeta(meta) || !isNeighborhoods(neighborhoods)) return shapeProblems;
  const files = timelineFiles as Record<string, Timelines>;
  const rows = search as SearchRow[];
  const features = buildings as BuildingFeature[] | undefined;

  const problems: string[] = [];
  const slugs = Object.keys(files);
  const tenantsBySlug = (slug: string): Tenant[] => Object.values(files[slug] ?? {}).flat();
  const allTenants = slugs.flatMap(tenantsBySlug);
  // The file that holds each building, and the buildings that more than one file holds.
  const fileOf = new Map<string, string>();
  for (const slug of slugs) {
    for (const id of Object.keys(files[slug] ?? {})) {
      const other = fileOf.get(id);
      if (other !== undefined) problems.push(`${id}: in timelines/${other}.json and timelines/${slug}.json`);
      else fileOf.set(id, slug);
    }
  }
  const tenantsOf = (id: string): Tenant[] => files[fileOf.get(id) ?? '']?.[id] ?? [];
  const years = Array.from({ length: meta.last_year - meta.first_year + 1 }, (_, i) => meta.first_year + i);

  // meta.json
  if (meta.first_year !== FIRST_YEAR) problems.push(`meta first_year is ${meta.first_year}, expected ${FIRST_YEAR}`);
  if (meta.last_year !== Number(meta.registry_as_of.slice(0, 4))) {
    problems.push(`meta last_year ${meta.last_year} is not the year of registry_as_of ${meta.registry_as_of}`);
  }
  if (!AREAS.includes(meta.area)) problems.push(`meta area is ${meta.area}, expected one of ${AREAS.join(', ')}`);
  if (JSON.stringify(meta.tiles) !== JSON.stringify(TILES)) {
    problems.push(`meta tiles is ${JSON.stringify(meta.tiles)}, expected ${JSON.stringify(TILES)}`);
  }
  const [west, south, east, north] = meta.bbox;
  if (!(west < east && south < north)) problems.push(`meta bbox ${JSON.stringify(meta.bbox)} is not west, south, east, north`);
  if (meta.building_count !== fileOf.size) {
    problems.push(`meta building_count ${meta.building_count} but the timelines hold ${fileOf.size} buildings`);
  }
  if (meta.tenant_count !== allTenants.length) {
    problems.push(`meta tenant_count ${meta.tenant_count} but the timelines hold ${allTenants.length} tenants`);
  }
  if (meta.neighborhood_count !== neighborhoods.length) {
    problems.push(`meta neighborhood_count ${meta.neighborhood_count} but neighborhoods.json has ${neighborhoods.length}`);
  }

  // neighborhoods.json
  checkNeighborhoods(neighborhoods, files, meta, years, problems);

  // the building features, when the bundle has them
  if (features) checkFeatures(features, meta, neighborhoods, files, fileOf, years, problems);

  // each tenant list
  for (const [slug, file] of Object.entries(files)) {
    for (const [id, tenants] of Object.entries(file)) {
      tenants.forEach((tenant, index) => {
        for (const key of ['start', 'end'] as const) {
          const value = tenant[key];
          if (value !== null && !Number.isInteger(value)) problems.push(`${id}[${index}]: ${key} ${value} is not an integer`);
        }
        if (tenant.status === 'closed_unknown' && tenant.end !== null) {
          problems.push(`${id}[${index}]: closed_unknown tenant has end ${tenant.end}, expected null`);
        }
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
    // Keys are sorted.
    const keys = Object.keys(file);
    if (keys.some((key, index) => index > 0 && (keys[index - 1] ?? '') > key)) {
      problems.push(`timelines/${slug}.json: building ids are not sorted`);
    }
  }

  checkSearch(rows, neighborhoods, files, fileOf, tenantsOf, features, problems);
  checkPlaces(meta, places as PlaceRow[] | undefined, problems);
  return problems;
}

function checkNeighborhoods(
  neighborhoods: readonly Neighborhood[],
  files: Record<string, Timelines>,
  meta: Meta,
  years: readonly number[],
  problems: string[],
) {
  const slugs = new Set<string>();
  neighborhoods.forEach((neighborhood, index) => {
    const { slug, name } = neighborhood;
    const where = `neighborhood ${slug}`;
    if (slugs.has(slug)) problems.push(`${where}: slug appears twice`);
    slugs.add(slug);
    if (slug !== slugify(name)) problems.push(`${where}: slug is not the slug of its name ${name}`);
    const previous = neighborhoods[index - 1];
    if (previous && previous.name.toLowerCase() > name.toLowerCase()) {
      problems.push(`${where}: not sorted by name (after ${previous.name})`);
    }
    const file = files[slug];
    if (!file) {
      problems.push(`${where}: no timelines/${slug}.json`);
      return;
    }
    const tenants = Object.values(file).flat();
    if (neighborhood.buildings !== Object.keys(file).length) {
      problems.push(`${where}: buildings ${neighborhood.buildings} but its timelines hold ${Object.keys(file).length}`);
    }
    if (neighborhood.tenants !== tenants.length) {
      problems.push(`${where}: tenants ${neighborhood.tenants} but its timelines hold ${tenants.length}`);
    }
    const [w, s, e, n] = neighborhood.bbox;
    if (!(w <= e && s <= n)) problems.push(`${where}: bbox ${JSON.stringify(neighborhood.bbox)} is not west, south, east, north`);
    if (!inside(neighborhood.bbox, meta.bbox)) problems.push(`${where}: bbox is not inside meta bbox`);
    const listed = neighborhood.years.map((row) => row.year);
    if (listed.join() !== years.join()) {
      problems.push(`${where}: years run ${listed[0]} to ${listed[listed.length - 1]} (${listed.length} rows), expected ${years[0]} to ${years[years.length - 1]}`);
      return;
    }
    for (const row of neighborhood.years) {
      const expected = expectedCounts(tenants, row.year);
      for (const key of Object.keys(expected) as (keyof typeof expected)[]) {
        if (row[key] !== expected[key]) problems.push(`${where}: ${row.year} ${key} is ${row[key]} but its tenants give ${expected[key]}`);
      }
    }
  });
  for (const slug of Object.keys(files)) {
    if (!slugs.has(slug)) problems.push(`timelines/${slug}.json: no neighborhood ${slug} in neighborhoods.json`);
  }
}

function checkFeatures(
  features: readonly BuildingFeature[],
  meta: Meta,
  neighborhoods: readonly Neighborhood[],
  files: Record<string, Timelines>,
  fileOf: ReadonlyMap<string, string>,
  years: readonly number[],
  problems: string[],
) {
  const ids = features.map((feature) => feature.properties.id);
  const idSet = new Set(ids);
  if (idSet.size !== ids.length) problems.push('buildings.geojsonl has duplicate building ids');
  if (meta.building_count !== features.length) {
    problems.push(`meta building_count ${meta.building_count} but buildings.geojsonl has ${features.length} features`);
  }
  for (const id of ids) if (!fileOf.has(id)) problems.push(`${id}: no timeline`);
  for (const id of fileOf.keys()) if (!idSet.has(id)) problems.push(`timeline ${id} has no building`);

  for (const { properties, geometry } of features) {
    const { id, n, nb } = properties;
    const slug = fileOf.get(id);
    const tenants = files[slug ?? '']?.[id] ?? [];
    if (!GEOMETRY_TYPES.includes(geometry.type)) problems.push(`${id}: geometry is ${geometry.type}`);
    if (slug !== undefined && nb !== slug) problems.push(`${id}: nb is ${String(nb)} but its timeline is in timelines/${slug}.json`);
    if (!Number.isInteger(n)) problems.push(`${id}: n ${String(n)} is not an integer`);
    else if (n !== tenants.length) problems.push(`${id}: n ${n} but the timeline has ${tenants.length} tenants`);

    const bounds = geometryBounds(geometry);
    if (bounds) {
      const [w, s, e, nn] = bounds;
      const { cx, cy } = properties;
      if (!isNumber(cx) || Math.abs(cx - (w + e) / 2) > EPSILON) problems.push(`${id}: cx ${String(cx)} is not the center of its bounding box`);
      if (!isNumber(cy) || Math.abs(cy - (s + nn) / 2) > EPSILON) problems.push(`${id}: cy ${String(cy)} is not the center of its bounding box`);
    }

    const storefronts = tenants.filter((tenant) => tenant.storefront === true);
    const { ns } = properties;
    if (!Number.isInteger(ns)) problems.push(`${id}: ns ${String(ns)} is not an integer`);
    else if (ns !== storefronts.length) {
      problems.push(`${id}: ns ${String(ns)} but ${storefronts.length} of its tenants are storefronts`);
    }
    for (const year of years) {
      const code: unknown = properties[`y${year}`];
      if (typeof code !== 'number' || !Number.isInteger(code) || code < 0 || code > 3) {
        problems.push(`${id}: y${year} is ${String(code)}, expected an integer 0 to 3`);
      } else if (code !== expectedCode(tenants, year)) {
        problems.push(`${id}: y${year} is ${code} but its tenants give ${expectedCode(tenants, year)}`);
      }
      const storefrontCode: unknown = properties[`s${year}`];
      if (typeof storefrontCode !== 'number' || !Number.isInteger(storefrontCode) || storefrontCode < 0 || storefrontCode > 3) {
        problems.push(`${id}: s${year} is ${String(storefrontCode)}, expected an integer 0 to 3`);
        continue;
      }
      const expected = expectedCode(storefronts, year);
      if (storefrontCode !== expected) problems.push(`${id}: s${year} is ${storefrontCode} but its storefront tenants give ${expected}`);
      if (typeof code === 'number' && (storefrontCode & ~code) !== 0) {
        problems.push(`${id}: s${year} ${storefrontCode} is not a subset of y${year} ${code}`);
      }
    }
  }

  // The bounds: meta.bbox bounds every building, and a neighborhood's bbox the buildings of that neighborhood.
  const boundsOf = (list: readonly BuildingFeature[]): Bbox[] =>
    list.map(({ geometry }) => geometryBounds(geometry)).filter((bounds): bounds is Bbox => bounds !== null);
  const all = boundsOf(features);
  if (all.length > 0) {
    if (!sameBbox(meta.bbox, unionBounds(all))) problems.push('meta bbox is not the bounds of the buildings');
    for (const neighborhood of neighborhoods) {
      const own = boundsOf(features.filter(({ properties }) => properties.nb === neighborhood.slug));
      if (own.length > 0 && !sameBbox(neighborhood.bbox, unionBounds(own))) {
        problems.push(`neighborhood ${neighborhood.slug}: bbox is not the bounds of its buildings`);
      }
    }
  }
}

function checkSearch(
  rows: readonly SearchRow[],
  neighborhoods: readonly Neighborhood[],
  files: Record<string, Timelines>,
  fileOf: ReadonlyMap<string, string>,
  tenantsOf: (id: string) => Tenant[],
  features: readonly BuildingFeature[] | undefined,
  problems: string[],
) {
  const featureOf = new Map(features?.map((feature) => [feature.properties.id, feature]));
  const rowIds = new Set<string>();
  rows.forEach(([label, id, nb, cx, cy], index) => {
    const where = `search row ${index} (${id})`;
    if (rowIds.has(id)) problems.push(`${where}: building appears twice`);
    rowIds.add(id);
    const slug = fileOf.get(id);
    if (slug === undefined) {
      problems.push(`${where}: no such building`);
      return;
    }
    if (nb !== slug) problems.push(`${where}: nb is ${nb} but the building is in timelines/${slug}.json`);
    const expectedLabel = buildingAddress(tenantsOf(id));
    if (label !== expectedLabel) problems.push(`${where}: label ${JSON.stringify(label)} but its address is ${JSON.stringify(expectedLabel)}`);
    const feature = featureOf.get(id);
    if (feature) {
      if (cx !== feature.properties.cx || cy !== feature.properties.cy) problems.push(`${where}: cx, cy differ from the building's`);
    } else {
      const bbox = neighborhoods.find((neighborhood) => neighborhood.slug === slug)?.bbox;
      if (bbox && !inside([cx, cy, cx, cy], bbox)) problems.push(`${where}: cx, cy are outside the bbox of ${slug}`);
    }
    const previous = rows[index - 1];
    if (previous) {
      const [before, after] = [previous[0].toLowerCase(), label.toLowerCase()];
      if (before > after || (before === after && previous[1] > id)) {
        problems.push(`${where}: not sorted by label (case-insensitive), then id`);
      }
    }
  });
  for (const [id, slug] of fileOf) {
    const hasAddress = buildingAddress(files[slug]?.[id] ?? []) !== null;
    if (hasAddress && !rowIds.has(id)) problems.push(`${id}: has an address but no search row`);
  }
}

const PLACE_GROUP_LABELS = PLACE_GROUPS.map(({ label }) => label);
/** Words of the Overture category with the underscores turned to spaces and each word capitalized: `Indian Restaurant`. */
const CATEGORY_TEXT = /^[A-Z0-9][a-z0-9]*(?: [A-Z0-9][a-z0-9]*)*$/;

const hasSixDecimalsAtMost = (value: number): boolean => Number(value.toFixed(6)) === value;
/** Text with something in it and no space around it. */
const isTrimmedText = (value: string): boolean => value !== '' && value === value.trim();

function checkPlaces(meta: Meta, rows: readonly PlaceRow[] | undefined, problems: string[]) {
  const info = meta.places;
  if (!info) {
    if (rows !== undefined) problems.push('places.json is there, but meta.json has no places entry (meta.places)');
    return;
  }
  if (rows === undefined) {
    problems.push('meta.places names a places file, but the bundle has no places.json');
    return;
  }
  if (info.file !== 'places.json') problems.push(`meta.places file is ${info.file}, expected places.json`);
  if (info.count !== rows.length) problems.push(`meta.places count ${info.count} but places.json has ${rows.length} rows`);
  if (info.min_confidence !== 0.6) problems.push(`meta.places min_confidence is ${info.min_confidence}, expected 0.6`);
  if (JSON.stringify(info.groups) !== JSON.stringify(PLACE_GROUP_LABELS)) {
    problems.push(`meta.places groups is ${JSON.stringify(info.groups)}, expected ${JSON.stringify(PLACE_GROUP_LABELS)}`);
  }

  rows.forEach(([lon, lat, group, name, category, address, phone, website], index) => {
    const where = `places row ${index} (${JSON.stringify(name)})`;
    if (!hasSixDecimalsAtMost(lon)) problems.push(`${where}: lon ${lon} has more than 6 decimals`);
    if (!hasSixDecimalsAtMost(lat)) problems.push(`${where}: lat ${lat} has more than 6 decimals`);
    if (!isTrimmedText(name)) problems.push(`${where}: name is blank or has space around it`);
    if (category !== null && !CATEGORY_TEXT.test(category)) {
      problems.push(`${where}: category ${JSON.stringify(category)} is not the Overture category with each word capitalized`);
    }
    if (address !== null && !isTrimmedText(address)) problems.push(`${where}: address ${JSON.stringify(address)} is empty or has space around it, expected null for none`);
    // As Overture has it: mostly E.164, but the city has `(415) 681-1312`, `415-771-1400` and `+1311` too.
    if (phone !== null && !isTrimmedText(phone)) problems.push(`${where}: phone ${JSON.stringify(phone)} is empty or has space around it, expected null for none`);
    if (website !== null && !isTrimmedText(website)) problems.push(`${where}: website ${JSON.stringify(website)} is empty or has space around it, expected null for none`);

    // Sorted by group, then name without regard to case, then lon, then lat. The Overture id, which breaks a tie, is not written.
    const previous = rows[index - 1];
    if (previous) {
      const [beforeName, afterName] = [previous[3].toLowerCase(), name.toLowerCase()];
      const order =
        previous[2] - group || (beforeName < afterName ? -1 : beforeName > afterName ? 1 : 0) || previous[0] - lon || previous[1] - lat;
      if (order > 0) problems.push(`${where}: not sorted by group, name (case-insensitive), lon, lat`);
    }
  });
}
