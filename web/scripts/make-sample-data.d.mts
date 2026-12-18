/**
 * Writes the sample bundle (meta.json with its `places` entry, neighborhoods.json, timelines/<slug>.json, search.json,
 * places.json, buildings.geojsonl) into `outDir`. It writes no buildings.pmtiles.
 */
export function writeSampleBundle(outDir: string): {
  building_count: number;
  tenant_count: number;
  places: { file: string; count: number; min_confidence: number; groups: string[] };
};
