import type { Selection } from '../data/types';

type ClickedFeature = { properties?: Record<string, unknown> | null };

/** Id of the building under a click: the first rendered feature that carries a string id. */
export function pickBuildingId(features: readonly ClickedFeature[]): string | null {
  for (const feature of features) {
    const id = feature.properties?.id;
    if (typeof id === 'string') return id;
  }
  return null;
}

/**
 * The building under a click, with what the app needs to open and fly to it: the first rendered feature that
 * carries a string id and neighborhood and a numeric center. A tile cuts a building at its edge, so the same
 * building may be rendered in several pieces; each piece carries the whole building's center.
 */
export function pickSelection(features: readonly ClickedFeature[]): Selection | null {
  for (const feature of features) {
    const { id, nb, cx, cy } = feature.properties ?? {};
    if (typeof id === 'string' && typeof nb === 'string' && typeof cx === 'number' && typeof cy === 'number') {
      return { id, nb, cx, cy };
    }
  }
  return null;
}
