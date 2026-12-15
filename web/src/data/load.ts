import type { BuildingCollection, Meta, Timelines } from './types';
import { isBuildingCollection, isMeta, isTimelines } from './validate';

export type DataFile = 'meta.json' | 'buildings.geojson' | 'timelines.json';

export type Bundle = {
  meta: Meta;
  buildings: BuildingCollection;
  timelines: Timelines;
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
export const loadBuildings = () => fetchJson('buildings.geojson', isBuildingCollection);
export const loadTimelines = () => fetchJson('timelines.json', isTimelines);

/** Loads meta.json first, then the two big files in parallel. */
export async function loadBundle(): Promise<Bundle> {
  const meta = await loadMeta();
  const [buildings, timelines] = await Promise.all([loadBuildings(), loadTimelines()]);
  return { meta, buildings, timelines };
}
