import type { Feature, MultiPolygon, Polygon } from 'geojson';

// Shapes of the bundle files. See docs/bundle-contract.md (Layout, M4: whole city).

/** West, south, east, north in degrees. */
export type Bbox = [west: number, south: number, east: number, north: number];

/** The vector tile file the map streams, and the layer, zooms and name the buildings have in it. */
export type TilesInfo = { file: string; layer: string; minzoom: number; maxzoom: number };

/** The places file of a bundle (M4b). A bundle without it has no places layer. */
export type PlacesInfo = {
  /** File name under the data folder: `places.json`. */
  file: string;
  count: number;
  /** Overture's confidence a place needed to be kept. */
  min_confidence: number;
  /** The names of the five groups, in the order of a row's `group`. */
  groups: string[];
};

export type Meta = {
  /** `mission` or `san-francisco`. */
  area: string;
  registry_as_of: string;
  overture_release: string;
  first_year: number;
  last_year: number;
  building_count: number;
  tenant_count: number;
  /** Bounds of every building. */
  bbox: Bbox;
  tiles: TilesInfo;
  neighborhood_count: number;
  /** Present when the bundle has `places.json`; absent in a bundle from before M4b. */
  places?: PlacesInfo;
};

/** Tenant counts of one neighborhood in one year, over every tenant and over storefront tenants only. */
export type NeighborhoodYear = {
  year: number;
  arrivals: number;
  departures: number;
  storefront_arrivals: number;
  storefront_departures: number;
};

/** One entry of neighborhoods.json: a summary, so the app need not load the neighborhood's tenants to count them. */
export type Neighborhood = {
  slug: string;
  name: string;
  bbox: Bbox;
  buildings: number;
  tenants: number;
  /** One row for every year from the first to the last year of the data. */
  years: NeighborhoodYear[];
};

/** What the map reports for a building: enough to open its panel and to fly to it, with no geometry lookup. */
export type Selection = { id: string; nb: string; cx: number; cy: number };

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
 * Properties of a building in the tiles. Year codes live in `y<year>`: 0 none, 1 arrivals, 2 departures, 3 both.
 * The `s<year>` codes are the same computed over storefront tenants only, and `ns` is how many storefront
 * tenants the building has. `nb` is the building's neighborhood slug; `cx` and `cy` are the center of its bounding
 * box (the whole building, which a tile may cut).
 */
export type BuildingProperties = {
  id: string;
  n: number;
  ns: number;
  nb: string;
  cx: number;
  cy: number;
  [yearProperty: `y${number}`]: number;
  [storefrontYearProperty: `s${number}`]: number;
};

/** A building as written to buildings.geojsonl, which `make tiles` turns into the tiles. */
export type BuildingFeature = Feature<Polygon | MultiPolygon, BuildingProperties>;

/** Tenants per building, keyed by building id, in display order. One timelines/<slug>.json holds one neighborhood. */
export type Timelines = Record<string, Tenant[]>;
