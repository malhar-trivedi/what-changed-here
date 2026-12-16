import type { BuildingCollection, Meta, Tenant, Timelines } from './types';

type Obj = Record<string, unknown>;

const isObject = (value: unknown): value is Obj =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isString = (value: unknown): value is string => typeof value === 'string';
const isNullOr = (check: (value: unknown) => boolean) => (value: unknown) => value === null || check(value);

const TENANT_STATUSES: readonly unknown[] = ['open', 'closed', 'closed_unknown'];
const PLACE_STATUSES: readonly unknown[] = ['open', 'permanently_closed'];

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
    isNumber(value.tenant_count)
  );
}

export function isBuildingCollection(value: unknown): value is BuildingCollection {
  return (
    isObject(value) &&
    value.type === 'FeatureCollection' &&
    Array.isArray(value.features) &&
    value.features.every(
      (feature: unknown) =>
        isObject(feature) &&
        feature.type === 'Feature' &&
        isObject(feature.geometry) &&
        isObject(feature.properties) &&
        isString(feature.properties.id),
    )
  );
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
