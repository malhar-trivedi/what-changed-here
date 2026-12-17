import type { PlaceRow } from '../lib/places';
import type { SearchRow } from '../lib/search';
import type { Meta, Neighborhood, PlacesInfo } from './types';
import { isMeta, isNeighborhoods, isPlaceRows, isSearchRows, isTimelines } from './validate';

/**
 * A file of the data bundle, as named under `<BASE_URL>data/`. The map streams `buildings.pmtiles` itself. The places
 * file is the one `meta.places.file` names (`places.json`).
 */
export type DataFile =
  | 'meta.json'
  | 'neighborhoods.json'
  | 'search.json'
  | `timelines/${string}.json`
  | `${string}.json`;

/** What the app needs at start: the totals, and one summary per neighborhood. Tenants load per neighborhood. */
export type Bundle = {
  meta: Meta;
  neighborhoods: Neighborhood[];
};

/** A bundle file could not be fetched, parsed or recognised. `file` names it. */
export class BundleLoadError extends Error {
  readonly file: DataFile;

  constructor(file: DataFile, reason: string) {
    super(`Could not load ${file}: ${reason}`);
    this.name = 'BundleLoadError';
    this.file = file;
  }
}

async function fetchJson<T>(file: DataFile, isExpected: (value: unknown) => value is T): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${import.meta.env.BASE_URL}data/${file}`);
  } catch {
    throw new BundleLoadError(file, 'the request failed');
  }
  if (!response.ok) throw new BundleLoadError(file, `HTTP ${response.status}`);

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new BundleLoadError(file, 'the file is not valid JSON');
  }
  if (!isExpected(body)) throw new BundleLoadError(file, 'the file does not have the expected format');
  return body;
}

export const loadMeta = () => fetchJson('meta.json', isMeta);
export const loadNeighborhoods = () => fetchJson('neighborhoods.json', isNeighborhoods);
/** The tenants of one neighborhood's buildings, keyed by building id. */
export const loadTimelines = (slug: string) => fetchJson(`timelines/${slug}.json`, isTimelines);

/** One row per building with an address, for the address search. Loaded on the first use of the search box. */
export const loadSearchIndex = (): Promise<SearchRow[]> => fetchJson('search.json', isSearchRows);

/** The Overture places, one row each, from the file meta.json names. Loaded the first time the places layer is shown. */
export const loadPlaces = ({ file }: PlacesInfo): Promise<PlaceRow[]> => fetchJson(file as DataFile, isPlaceRows);

/** Loads meta.json first, then neighborhoods.json. */
export async function loadBundle(): Promise<Bundle> {
  const meta = await loadMeta();
  const neighborhoods = await loadNeighborhoods();
  return { meta, neighborhoods };
}
