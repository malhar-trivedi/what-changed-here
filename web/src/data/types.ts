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
};

/** Year codes live in `y<year>` properties: 0 none, 1 arrivals, 2 departures, 3 both. */
export type BuildingProperties = {
  id: string;
  n: number;
  [yearProperty: `y${number}`]: number;
};

export type BuildingCollection = FeatureCollection<Polygon | MultiPolygon, BuildingProperties>;

/** Tenants per building, keyed by building id, in display order. */
export type Timelines = Record<string, Tenant[]>;
