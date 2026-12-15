type ClickedFeature = { properties?: Record<string, unknown> | null };

/** Id of the building under a click: the first rendered feature that carries a string id. */
export function pickBuildingId(features: readonly ClickedFeature[]): string | null {
  for (const feature of features) {
    const id = feature.properties?.id;
    if (typeof id === 'string') return id;
  }
  return null;
}
