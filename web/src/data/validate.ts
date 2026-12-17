import type { PlaceRow } from '../lib/places';
import type { SearchRow } from '../lib/search';
import type { Meta, Neighborhood, NeighborhoodYear, Tenant, Timelines } from './types';

type Obj = Record<string, unknown>;

const isObject = (value: unknown): value is Obj =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isString = (value: unknown): value is string => typeof value === 'string';
const isNullOr = (check: (value: unknown) => boolean) => (value: unknown) => value === null || check(value);

const TENANT_STATUSES: readonly unknown[] = ['open', 'closed', 'closed_unknown'];
const PLACE_STATUSES: readonly unknown[] = ['open', 'permanently_closed'];

const isBbox = (value: unknown): boolean => Array.isArray(value) && value.length === 4 && value.every(isNumber);

const isTiles = (value: unknown): boolean =>
  isObject(value) &&
  isString(value.file) &&
  isString(value.layer) &&
  isNumber(value.minzoom) &&
  isNumber(value.maxzoom);

const isPlacesInfo = (value: unknown): boolean =>
  isObject(value) &&
  isString(value.file) &&
  isNumber(value.count) &&
  isNumber(value.min_confidence) &&
  Array.isArray(value.groups) &&
  value.groups.every(isString);

export function isMeta(value: unknown): value is Meta {
  return (
    isObject(value) &&
    isString(value.area) &&
    isString(value.registry_as_of) &&
    isString(value.overture_release) &&
    isNumber(value.first_year) &&
    isNumber(value.last_year) &&
    value.first_year <= value.last_year &&
    isNumber(value.building_count) &&
    isNumber(value.tenant_count) &&
    isBbox(value.bbox) &&
    isTiles(value.tiles) &&
    isNumber(value.neighborhood_count) &&
    // Absent in a bundle from before M4b, which then has no places layer.
    (value.places === undefined || isPlacesInfo(value.places))
  );
}

const isNeighborhoodYear = (value: unknown): value is NeighborhoodYear =>
  isObject(value) &&
  isNumber(value.year) &&
  isNumber(value.arrivals) &&
  isNumber(value.departures) &&
  isNumber(value.storefront_arrivals) &&
  isNumber(value.storefront_departures);

/** The rows are the neighborhood's years in order, one after the other: a missing year is a broken file. */
const isConsecutiveYears = (rows: readonly NeighborhoodYear[]): boolean =>
  rows.every((row, index) => index === 0 || row.year === (rows[index - 1]?.year ?? NaN) + 1);

function isNeighborhood(value: unknown): value is Neighborhood {
  return (
    isObject(value) &&
    isString(value.slug) &&
    isString(value.name) &&
    isBbox(value.bbox) &&
    isNumber(value.buildings) &&
    isNumber(value.tenants) &&
    Array.isArray(value.years) &&
    value.years.every(isNeighborhoodYear) &&
    isConsecutiveYears(value.years)
  );
}

export function isNeighborhoods(value: unknown): value is Neighborhood[] {
  return Array.isArray(value) && value.every(isNeighborhood);
}

function isTenant(value: unknown): value is Tenant {
  return (
    isObject(value) &&
    isString(value.name) &&
    isString(value.address) &&
    isNullOr(isNumber)(value.start) &&
    isNullOr(isNumber)(value.end) &&
    TENANT_STATUSES.includes(value.status) &&
    isNullOr(isString)(value.category) &&
    isNullOr(isString)(value.type) &&
    isNullOr(isString)(value.place) &&
    // The M3 fields are optional here, so the app still reads data from before they existed.
    (value.storefront === undefined || typeof value.storefront === 'boolean') &&
    (value.place_status === undefined || value.place_status === null || PLACE_STATUSES.includes(value.place_status))
  );
}

export function isTimelines(value: unknown): value is Timelines {
  return (
    isObject(value) &&
    Object.values(value).every((tenants) => Array.isArray(tenants) && tenants.every(isTenant))
  );
}

const isSearchRow = (value: unknown): value is SearchRow =>
  Array.isArray(value) &&
  value.length === 5 &&
  isString(value[0]) &&
  isString(value[1]) &&
  isString(value[2]) &&
  isNumber(value[3]) &&
  isNumber(value[4]);

/** search.json: a list of `[label, id, nb, cx, cy]` rows. */
export function isSearchRows(value: unknown): value is SearchRow[] {
  return Array.isArray(value) && value.every(isSearchRow);
}

const isPlaceRow = (value: unknown): value is PlaceRow =>
  Array.isArray(value) &&
  value.length === 8 &&
  isNumber(value[0]) &&
  isNumber(value[1]) &&
  Number.isInteger(value[2]) &&
  (value[2] as number) >= 0 &&
  (value[2] as number) <= 4 &&
  isString(value[3]) &&
  isNullOr(isString)(value[4]) &&
  isNullOr(isString)(value[5]) &&
  isNullOr(isString)(value[6]) &&
  isNullOr(isString)(value[7]);

/** places.json: a list of `[lon, lat, group, name, category, address, phone, website]` rows, groups 0 to 4. */
export function isPlaceRows(value: unknown): value is PlaceRow[] {
  return Array.isArray(value) && value.every(isPlaceRow);
}
