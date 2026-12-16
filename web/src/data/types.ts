import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson';

// Shapes of the three bundle files. See docs/bundle-contract.md.

export type Meta = {
  area: string;
  registry_as_of: string;
  overture_release: string;
  first_year: number;
  last_year: number;
  building_count: number;
  tenant_count: number;
};

export type TenantStatus = 'open' | 'closed' | 'closed_unknown';

export type Tenant = {
  name: string;
  address: string;
  start: number | null;
  end: number | null;
  status: TenantStatus;
  /** Raw Overture category, kept for provenance. The app shows `type`, not this. */
  category: string | null;
  /** Display label for the kind of business (never a raw code), or null when unknown. */
  type: string | null;
  place: string | null;
  /**
   * False when the row looks like a landlord, a unit-level or a building-name registration. A bundle from before
   * this field existed has none, and the app then counts the tenant as a storefront.
   */
  storefront?: boolean;
  /** The linked Overture place's operating status; null when not linked or the place has none. */
  place_status?: PlaceStatus | null;
};

export type PlaceStatus = 'open' | 'permanently_closed';

/**
 * Year codes live in `y<year>` properties: 0 none, 1 arrivals, 2 departures, 3 both. The `s<year>` codes are the
 * same computed over storefront tenants only, and `ns` is how many storefront tenants the building has. A bundle
 * from before M3 has neither, and the app then falls back to the `y<year>` codes.
 */
export type BuildingProperties = {
  id: string;
  n: number;
  ns?: number;
  [yearProperty: `y${number}`]: number;
  [storefrontYearProperty: `s${number}`]: number;
};

export type BuildingCollection = FeatureCollection<Polygon | MultiPolygon, BuildingProperties>;

/** Tenants per building, keyed by building id, in display order. */
export type Timelines = Record<string, Tenant[]>;
