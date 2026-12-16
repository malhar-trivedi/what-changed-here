import { addProtocol, type VectorSourceSpecification } from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import type { Meta } from '../data/types';

let registered = false;

/**
 * Teaches MapLibre the `pmtiles://` scheme, so a source can read tiles out of one static file with range requests.
 * MapLibre keeps the protocol for the whole page, so this does its work once however often it is called.
 */
export function registerPmtilesProtocol(): void {
  if (registered) return;
  registered = true;
  addProtocol('pmtiles', new Protocol().tile);
}

/**
 * The map source for the building tiles. MapLibre did not resolve a relative url after `pmtiles://`, so the url is
 * made absolute against the page (which also follows the app's base path).
 */
export function buildingSourceSpec({ tiles }: Pick<Meta, 'tiles'>): VectorSourceSpecification {
  const file = new URL(`${import.meta.env.BASE_URL}data/${tiles.file}`, window.location.href).href;
  return { type: 'vector', url: `pmtiles://${file}`, minzoom: tiles.minzoom, maxzoom: tiles.maxzoom };
}
