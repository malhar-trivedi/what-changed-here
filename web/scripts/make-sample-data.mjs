// Writes a small sample data bundle in the layout of docs/bundle-contract.md (M4: whole city): meta.json,
// neighborhoods.json, timelines/<slug>.json, search.json, places.json (M4b) and buildings.geojsonl. It stands in for the real bundle
// in tests. It does not write buildings.pmtiles: that needs tippecanoe (`make tiles`), and no test reads it.
//   node scripts/make-sample-data.mjs        writes to web/public/data/
//   import { writeSampleBundle }             writes to any directory (the tests use a temp dir)
// Deterministic: running it twice produces identical files. All names are made up.

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REGISTRY_AS_OF = '2026-12-14';
const OVERTURE_RELEASE = '2026-11-18.0';
const FIRST_YEAR = 2014;
const LAST_YEAR = Number(REGISTRY_AS_OF.slice(0, 4));

// --- Tenants -------------------------------------------------------------------------------

// The contract's display `type`: the category humanized (underscores become spaces, first letter
// upper-case). A tenant with no category may still carry an explicit type (as if from the registry).
const humanize = (category) => `${category.charAt(0).toUpperCase()}${category.slice(1).replaceAll('_', ' ')}`;
const withType = (tenant, type) => ({ ...tenant, type });
// A registration that looks like a landlord, a unit or a building name (contract section "Storefront"). It has no
// Overture place: a row linked to a place is always a storefront.
const nonStorefront = (tenant) => ({ ...tenant, storefront: false });
// What Overture says about the place a tenant is linked to ('open', 'permanently_closed' or null for no status).
// Only tenants with a category are linked to a place; every other tenant has no place status.
const withPlaceStatus = (tenant, placeStatus) => ({ ...tenant, placeStatus });
const LANDLORD_TYPE = 'Real estate and rental';

// address: undefined uses the building address, '' means the registry had none.
const open = (name, start, category = null, address) => ({ name, start, end: null, status: 'open', category, address });
const closed = (name, start, end, category = null, address) => ({ name, start, end, status: 'closed', category, address });
const adminClosed = (name, start, category = null, address) => ({ name, start, end: null, status: 'closed_unknown', category, address });

// One entry per building, in the order the buildings are laid out below (24 buildings).
// The comment on each line says which year codes it produces.
const SMALL_BUILDINGS = [
  // Valencia St, west side
  [withPlaceStatus(open('Marigold Cafe', 2015, 'cafe'), 'permanently_closed')], // 2015 arrival; Overture says the place closed
  [withPlaceStatus(closed('Lumen Books', 2009, 2016, 'bookstore'), 'permanently_closed')], // 2016 departure; no warning, it is closed
  [closed('Quill Print', 2012, 2018, 'printing_services'), withPlaceStatus(open('Fern Studio', 2018, 'yoga_studio'), null)], // 2018 both; Fern's place has no status
  [open('Plum Bakery', 2021, 'bakery', ''), withType(open('Anon Tailor', null, null), 'Personal services')], // 2021 arrival; first address blank
  [open('Iron Gym', 2005, 'gym'), closed('Pixel Repair', 2017, 2020, 'electronics')], // 2017 arrival, 2020 departure
  [open('Harbor Dental', 1999, 'dentist'), adminClosed('Opal Nails', 2013, 'beauty_salon')], // never a change
  // Valencia St, east side
  [open('Saffron Kitchen', 2014, 'restaurant'), closed('Moss Florist', 2014, 2016, 'florist')], // 2014 arrival, 2016 departure
  [open('Tide Tea', 2022, 'cafe'), closed('Kite Games', 2022, 2024, 'toy_store'), open('Lark Records', 2024, 'music_store')], // 2022 arrival, 2024 both
  [withType(open('Nimbus Cleaners', null), 'Dry cleaning - retail'), closed('Ember Pizza', 2019, 2019, 'restaurant')], // 2019 both (one tenant)
  [open('Quiet Co.', 2020, null, '')], // 2020 arrival; no address at all
  [closed('Juniper Salon', 2016, 2023, 'beauty_salon'), open('Sol Juice', 2023, 'juice_bar')], // 2016 arrival, 2023 both
  [open('Granite Bank', 1985, 'bank'), nonStorefront(withType(open('Holloway Properties LLC', 2018), LANDLORD_TYPE))], // 2018 arrival, a landlord's: y2018 1, s2018 0
  // Mission St, west side
  [open('Cobalt Cafe', 2018, 'cafe'), open('Birch Optical', 2018, 'optician'), closed('Dune Dojo', 2020, 2021, 'martial_arts_club')], // 2018, 2020 arrivals, 2021 departure
  [closed('Atlas Maps', 2010, 2019, 'bookstore')], // 2019 departure
  'BIG', // 60 tenants, every status
  [open('Willow Vintage', 2023, 'used_clothing_store'), closed('Cedar Cycle', 2011, 2023, 'bicycle_shop')], // 2023 both
  [
    nonStorefront(withType(open('Mission Row Holdings LLC', 2016), LANDLORD_TYPE)),
    nonStorefront(withType(closed('1801 Mission Partners', 2012, 2021), LANDLORD_TYPE)),
  ], // 2016 arrival, 2021 departure; no storefront: ns 0, every s code 0
  [open('Birdsong Bistro', 2025, 'restaurant'), open('Ripple Tea', 2026, 'cafe')], // 2025 and 2026 arrivals
  // Mission St, east side
  [open('Corner Deli', 1995, 'grocery_store'), closed('Zephyr Vapes', 2016, 2019, 'tobacco_shop')], // 2016 arrival, 2019 departure
  [open('Halo Hair', 2014, 'beauty_salon')], // 2014 arrival
  [closed('Brick Oven', 2013, 2026, 'pizza_restaurant')], // 2026 departure; building is a MultiPolygon
  [open('Echo Audio', 2019, 'electronics'), closed('Rune Arcade', 2019, 2022, 'arcade'), open('Loom Fabrics', 2022, 'fabric_store')], // 2019 arrival, 2022 both
  [open('Quartz Pharmacy', null, 'pharmacy'), closed('Tern Travel', null, 2018, 'travel_agency')], // 2018 departure, null starts
  [open('Vireo Bikes', 2020, 'bicycle_shop'), open('Wren Wine', 2020, 'wine_bar')], // 2020 arrival
];

const CATEGORIES = ['restaurant', 'cafe', 'clothing_store', 'beauty_salon', 'bar', 'grocery_store'];

/**
 * The i-th of the 60 big-building tenants: every status, with and without a start year and a category.
 * Every sixth one is not a storefront (unit-level registrations); those have no category, so no place.
 */
function bigTenant(i) {
  const name = `Unit ${String(i + 1).padStart(2, '0')} ${['Shoes', 'Tacos', 'Print', 'Salon', 'Tea', 'Games'][i % 6]}`;
  const category = i % 3 === 0 ? null : CATEGORIES[i % CATEGORIES.length];
  const start = 1995 + ((i * 5) % 28);
  switch (i % 6) {
    case 0:
      return open(name, start, category);
    case 1:
      return closed(name, start, Math.min(LAST_YEAR, start + 1 + (i % 6)), category);
    case 2:
      return adminClosed(name, start, category);
    case 3:
      return open(name, null, category);
    case 4:
      return adminClosed(name, null, category);
    default:
      return closed(name, null, FIRST_YEAR + (i % 13), category);
  }
}

/** 60 tenants cycling through every status. Without a category, every other one still has a type. */
function bigBuildingTenants() {
  return Array.from({ length: 60 }, (_, i) => {
    const tenant = bigTenant(i);
    const typed = tenant.category === null && i % 2 === 0 ? withType(tenant, 'Retail trade') : tenant;
    return i % 6 === 3 ? nonStorefront(typed) : typed;
  });
}

// Contract order: start ascending with null last, then name case-insensitively.
function sortTenants(tenants) {
  return tenants
    .map((tenant, index) => ({ tenant, index }))
    .sort(
      (a, b) =>
        (a.tenant.start ?? Infinity) - (b.tenant.start ?? Infinity) ||
        a.tenant.name.toLowerCase().localeCompare(b.tenant.name.toLowerCase()) ||
        a.index - b.index,
    )
    .map(({ tenant }) => tenant);
}

// Year code: 1 arrivals only, 2 departures only, 3 both. Administratively closed rows never count.
function yearCode(tenants, year) {
  const counted = tenants.filter((tenant) => tenant.status !== 'closed_unknown');
  const arrival = counted.some((tenant) => tenant.start === year);
  const departure = counted.some((tenant) => tenant.end === year);
  return (arrival ? 1 : 0) + (departure ? 2 : 0);
}

// --- Geometry ------------------------------------------------------------------------------

// Real intersections of Valencia St and Mission St with 18th to 21st St (lon, lat), north to south.
// The sample buildings sit on the three blocks between them, so they land on real streets.
const STREETS = [
  {
    name: 'VALENCIA ST',
    firstNumber: 800,
    corners: [[-122.421597, 37.761698], [-122.42144, 37.760101], [-122.421283, 37.758503], [-122.421126, 37.756906]],
  },
  {
    name: 'MISSION ST',
    firstNumber: 2200,
    corners: [[-122.419383, 37.761839], [-122.41923, 37.760244], [-122.419077, 37.758637], [-122.418924, 37.75704]],
  },
];
const BUILDING_LENGTH_M = 60; // along the street
const BUILDING_DEPTH_M = 26; // away from the street
const SETBACK_M = 11; // from the street centerline to the building face
const GAP_M = 8; // between the two buildings of a block side
const MULTIPOLYGON_INDEX = 20;

const M_PER_DEG_LAT = 110574;
const metersPerDegLon = (lat) => 111320 * Math.cos((lat * Math.PI) / 180);
const round6 = (value) => Number(value.toFixed(6));

/** Footprint of a rectangle, in meters along (t) and across (d) the block, as a closed lon/lat ring. */
function footprint(block, side, [t0, t1], [d0, d1]) {
  const { origin, along, across } = block;
  const lonPerM = 1 / metersPerDegLon(origin[1]);
  const at = (t, d) => {
    const x = along[0] * t + across[0] * side * d;
    const y = along[1] * t + across[1] * side * d;
    return [round6(origin[0] + x * lonPerM), round6(origin[1] + y / M_PER_DEG_LAT)];
  };
  const ring = [at(t0, d0), at(t1, d0), at(t1, d1), at(t0, d1)];
  return [[...ring, ring[0]]];
}

/** A block between two consecutive corners: its origin, length and unit vectors in meters (x east, y north). */
function makeBlock(from, to) {
  const x = (to[0] - from[0]) * metersPerDegLon(from[1]);
  const y = (to[1] - from[1]) * M_PER_DEG_LAT;
  const length = Math.hypot(x, y);
  const along = [x / length, y / length];
  return { origin: from, length, along, across: [-along[1], along[0]] };
}

/** Footprints and street addresses, ordered like SMALL_BUILDINGS: per street, west side then east side. */
function layout() {
  const places = [];
  for (const street of STREETS) {
    for (const side of [-1, 1]) {
      street.corners.slice(0, -1).forEach((corner, blockIndex) => {
        const block = makeBlock(corner, street.corners[blockIndex + 1]);
        const margin = (block.length - (2 * BUILDING_LENGTH_M + GAP_M)) / 2;
        for (const slot of [0, 1]) {
          const t0 = margin + slot * (BUILDING_LENGTH_M + GAP_M);
          const t1 = t0 + BUILDING_LENGTH_M;
          const depth = [SETBACK_M, SETBACK_M + BUILDING_DEPTH_M];
          const index = places.length;
          const geometry =
            index === MULTIPOLYGON_INDEX
              ? {
                  type: 'MultiPolygon',
                  coordinates: [
                    footprint(block, side, [t0, t0 + 0.45 * BUILDING_LENGTH_M], depth),
                    footprint(block, side, [t0 + 0.55 * BUILDING_LENGTH_M, t1], depth),
                  ],
                }
              : { type: 'Polygon', coordinates: footprint(block, side, [t0, t1], depth) };
          const number = street.firstNumber + blockIndex * 100 + slot * 20 + (side === 1 ? 1 : 0);
          places.push({ geometry, address: `${number} ${street.name} San Francisco CA 94110` });
        }
      });
    }
  }
  return places;
}

// --- Bundle --------------------------------------------------------------------------------

// A UUID-shaped id derived from a seed, so ids look like Overture GERS ids but stay deterministic.
function uuidLike(seed) {
  const hex = createHash('sha256').update(seed).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
const buildingId = (index) => uuidLike(`sample-building-${index}`);
const placeId = (buildingIndex, tenantIndex) => uuidLike(`sample-place-${buildingIndex}-${tenantIndex}`);

// Two made-up neighborhoods, one per street (the first 12 buildings are on Valencia St). The slash in the second
// name is there on purpose: the slug has to turn it into a dash.
const NEIGHBORHOODS = [
  { name: 'Valencia Corridor', buildings: (index) => index < 12 },
  { name: 'Mission St/Lower Block', buildings: (index) => index >= 12 },
];
const slugify = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const neighborhoodOf = (index) => NEIGHBORHOODS.find(({ buildings }) => buildings(index)).name;

const TILES = { file: 'buildings.pmtiles', layer: 'buildings', minzoom: 11, maxzoom: 16 };

/** West, south, east, north of every coordinate of the geometries, 6 decimals. */
function boundsOf(geometries) {
  const positions = geometries.flatMap((geometry) =>
    (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates).flatMap((polygon) => polygon.flat(1)),
  );
  const lons = positions.map(([lon]) => lon);
  const lats = positions.map(([, lat]) => lat);
  return [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)].map(round6);
}

// The shortest address without a unit marker, else the shortest of all; the first wins a tie (the contract's label rule).
const UNIT_MARKER = /#|\b(?:apt|unit|ste|suite|fl|floor|rm|room)\b/i;
function displayAddress(tenants) {
  const addresses = tenants.map(({ address }) => address.trim()).filter((address) => address !== '');
  const shortest = (list) => list.reduce((best, address) => (best === null || address.length < best.length ? address : best), null);
  return shortest(addresses.filter((address) => !UNIT_MARKER.test(address))) ?? shortest(addresses);
}

/** Tenant counts of one year: arrivals have `start == year`, departures `end == year`, closed_unknown counts for neither. */
function yearCounts(tenants, year) {
  const counted = tenants.filter((tenant) => tenant.status !== 'closed_unknown');
  const count = (list, key) => list.filter((tenant) => tenant[key] === year).length;
  const storefronts = counted.filter((tenant) => tenant.storefront);
  return {
    year,
    arrivals: count(counted, 'start'),
    departures: count(counted, 'end'),
    storefront_arrivals: count(storefronts, 'start'),
    storefront_departures: count(storefronts, 'end'),
  };
}

const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// --- Places (places.json, M4b) -------------------------------------------------------------

const PLACE_GROUP_NAMES = ['Food & Drink', 'Shopping', 'Arts & Sights', 'Parks & Recreation', 'Everything else'];
const MIN_CONFIDENCE = 0.6;

// Rows [lon, lat, group, name, category, address, phone, website] that the card has to cope with: a missing field,
// a website that is no web address, HTML and quotes in a name and an address, a phone outside the US. Made up.
const HAND_PLACES = [
  [-122.4195, 37.7581, 0, 'Marigold Cafe', 'Cafe', '1100 Valencia St, San Francisco', '+14155550101', 'https://marigold.example.com'],
  [-122.4206, 37.7611, 0, 'Saffron Kitchen', 'Indian Restaurant', '1205 Valencia St, San Francisco', '+14155550102', 'saffron.example.com/menu'],
  [-122.4188, 37.7559, 0, 'Tide Tea', 'Tea Room', null, null, null],
  [-122.4198, 37.7569, 1, 'Lumen Books', 'Bookstore', '1060 Valencia St, San Francisco', '+14155550103', 'https://lumen.example.com'],
  [-122.4201, 37.7576, 1, '<b>Bold & "Quoted" Books</b>', 'Used Bookstore', '"Rear" Entrance, 1 A St, San Francisco', '+14155550104', 'http://quoted.example.com/?a=1&b=2'],
  [-122.4182, 37.7603, 2, 'Foreign Matters Gallery', 'Art Gallery', '2534 Mission St, San Francisco', '+442071234567', 'javascript:alert(1)'],
  [-122.4179, 37.7591, 2, 'Plaza Mural', null, null, null, 'none'],
  [-122.4214, 37.7592, 3, 'Dolores Park', 'Park', null, null, null],
  [-122.4175, 37.7586, 3, 'Iron Gym', 'Gym', '2929 Mission St, San Francisco', '+14155550105', 'https://irongym.example.com'],
  [-122.4191, 37.7624, 4, 'Harbor Dental', 'Dentist', '3000 Mission St, San Francisco', '+14155550106', 'https://harbor.example.com'],
  [-122.4188, 37.7597, 4, 'Granite Bank', null, '3100 Mission St, San Francisco', '+14155550107', null],
];

// A grid of places, eight across and five down, a group to each: close enough to join clusters at city zoom.
const GRID_PLACES = Array.from({ length: 40 }, (_, n) => {
  const group = n % 5;
  const prefix = ['Corner Diner', 'Corner Shop', 'Corner Theater', 'Corner Court', 'Corner Office'][group];
  return [
    round6(-122.423 + (n % 8) * 0.0009),
    round6(37.754 + Math.floor(n / 8) * 0.0021),
    group,
    `${prefix} ${n}`,
    ['Restaurant', 'Clothing Store', 'Theater', 'Playground', 'Office'][group],
    `${100 + n} Sample St, San Francisco`,
    n % 3 === 0 ? null : `+1415555${String(1000 + n)}`,
    n % 4 === 0 ? null : `https://corner${n}.example.com`,
  ];
});

const compareNumber = (a, b) => a - b;

/** The sample's places.json rows, sorted as the contract says: group, name (case-insensitive), lon, lat. */
function buildSamplePlaces() {
  return [...HAND_PLACES, ...GRID_PLACES].sort(
    (a, b) =>
      compareNumber(a[2], b[2]) ||
      compareText(a[3].toLowerCase(), b[3].toLowerCase()) ||
      compareNumber(a[0], b[0]) ||
      compareNumber(a[1], b[1]),
  );
}

function buildSampleBundle() {
  const places = layout();
  if (places.length !== SMALL_BUILDINGS.length) throw new Error('layout and tenant lists differ in length');
  const years = Array.from({ length: LAST_YEAR - FIRST_YEAR + 1 }, (_, i) => FIRST_YEAR + i);

  const entries = places.map((place, index) => {
    const specs = SMALL_BUILDINGS[index] === 'BIG' ? bigBuildingTenants() : SMALL_BUILDINGS[index];
    const tenants = sortTenants(
      specs.map(({ name, start, end, status, category, type, address, storefront, placeStatus }, tenantIndex) => {
        // As in the real bundle, a row has a category exactly when it is linked to an Overture place.
        const linked = category !== null;
        return {
          name,
          address: address ?? place.address,
          start,
          end,
          status,
          category,
          type: type !== undefined ? type : category === null ? null : humanize(category),
          place: linked ? placeId(index, tenantIndex) : null,
          storefront: storefront !== false,
          place_status: linked ? (placeStatus === undefined ? 'open' : placeStatus) : null,
        };
      }),
    );
    const storefronts = tenants.filter((tenant) => tenant.storefront);
    const [west, south, east, north] = boundsOf([place.geometry]);
    const properties = { id: buildingId(index), n: tenants.length };
    for (const year of years) properties[`y${year}`] = yearCode(tenants, year);
    properties.ns = storefronts.length;
    for (const year of years) properties[`s${year}`] = yearCode(storefronts, year);
    properties.nb = slugify(neighborhoodOf(index));
    properties.cx = round6((west + east) / 2);
    properties.cy = round6((south + north) / 2);
    return { feature: { type: 'Feature', properties, geometry: place.geometry }, tenants };
  });
  entries.sort((a, b) => compareText(a.feature.properties.id, b.feature.properties.id));

  const neighborhoods = NEIGHBORHOODS.map(({ name }) => {
    const slug = slugify(name);
    const own = entries.filter(({ feature }) => feature.properties.nb === slug);
    const tenants = own.flatMap((entry) => entry.tenants);
    return {
      slug,
      name,
      bbox: boundsOf(own.map(({ feature }) => feature.geometry)),
      buildings: own.length,
      tenants: tenants.length,
      years: years.map((year) => yearCounts(tenants, year)),
    };
  }).sort((a, b) => compareText(a.name, b.name));

  const timelines = Object.fromEntries(
    neighborhoods.map(({ slug }) => [
      slug,
      Object.fromEntries(
        entries.filter(({ feature }) => feature.properties.nb === slug).map(({ feature, tenants }) => [feature.properties.id, tenants]),
      ),
    ]),
  );

  // One row per building that has an address, sorted by label (case-insensitive), then id.
  const search = entries
    .flatMap(({ feature, tenants }) => {
      const label = displayAddress(tenants);
      const { id, nb, cx, cy } = feature.properties;
      return label === null ? [] : [[label, id, nb, cx, cy]];
    })
    .sort((a, b) => compareText(a[0].toLowerCase(), b[0].toLowerCase()) || compareText(a[1], b[1]));

  const placeRows = buildSamplePlaces();
  const meta = {
    area: 'mission',
    registry_as_of: REGISTRY_AS_OF,
    overture_release: OVERTURE_RELEASE,
    first_year: FIRST_YEAR,
    last_year: LAST_YEAR,
    building_count: entries.length,
    tenant_count: entries.reduce((sum, { tenants }) => sum + tenants.length, 0),
    bbox: boundsOf(entries.map(({ feature }) => feature.geometry)),
    tiles: TILES,
    neighborhood_count: neighborhoods.length,
    places: { file: 'places.json', count: placeRows.length, min_confidence: MIN_CONFIDENCE, groups: PLACE_GROUP_NAMES },
  };
  return { meta, neighborhoods, timelines, search, places: placeRows, features: entries.map(({ feature }) => feature) };
}

const writeJson = (path, value) => writeFileSync(path, `${JSON.stringify(value)}\n`);

/**
 * Writes meta.json, neighborhoods.json, timelines/<slug>.json, search.json, places.json and buildings.geojsonl (one
 * feature per line) into `outDir` (created if needed). Returns the meta.
 */
export function writeSampleBundle(outDir) {
  const { meta, neighborhoods, timelines, search, places, features } = buildSampleBundle();
  mkdirSync(join(outDir, 'timelines'), { recursive: true });
  writeFileSync(join(outDir, 'meta.json'), `${JSON.stringify(meta, null, 2)}\n`);
  writeJson(join(outDir, 'neighborhoods.json'), neighborhoods);
  for (const [slug, bySlug] of Object.entries(timelines)) writeJson(join(outDir, 'timelines', `${slug}.json`), bySlug);
  writeJson(join(outDir, 'search.json'), search);
  writeJson(join(outDir, 'places.json'), places);
  writeFileSync(join(outDir, 'buildings.geojsonl'), features.map((feature) => `${JSON.stringify(feature)}\n`).join(''));
  return meta;
}

// Run directly (not imported): write the default location, web/public/data.
const thisFile = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === thisFile) {
  const outDir = join(dirname(thisFile), '..', 'public', 'data');
  const meta = writeSampleBundle(outDir);
  console.log(`Wrote ${meta.building_count} buildings and ${meta.tenant_count} tenants to ${outDir}`);
}
