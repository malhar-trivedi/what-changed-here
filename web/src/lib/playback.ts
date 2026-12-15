/** How long each year stays on screen while the play button runs: 2014 to 2026 plays in about 12 seconds. */
export const PLAYBACK_INTERVAL_MS = 900;

/** The year playback starts from: the selected year, or the first year when already on the last. */
export function playbackStart(year: number, min: number, max: number): number {
  return year >= max ? min : year;
}

/** One playback step: the next year, and whether that was the last (playback stops there). */
export function nextPlaybackYear(year: number, min: number, max: number): { year: number; done: boolean } {
  const next = Math.min(Math.max(year + 1, min), max);
  return { year: next, done: next >= max };
}
