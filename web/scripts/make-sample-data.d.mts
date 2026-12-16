/**
 * Writes the sample bundle (meta.json, neighborhoods.json, timelines/<slug>.json, search.json, buildings.geojsonl)
 * into `outDir`. It writes no buildings.pmtiles.
 */
export function writeSampleBundle(outDir: string): { building_count: number; tenant_count: number };
