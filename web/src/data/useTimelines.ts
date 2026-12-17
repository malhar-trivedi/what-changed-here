import { useCallback, useEffect, useState } from 'react';
import { loadTimelines } from './load';
import type { Timelines } from './types';

export type TimelinesState = {
  status: 'idle' | 'loading' | 'error' | 'ready';
  /** The tenants of the neighborhood's buildings, keyed by building id; null until `ready`. */
  timelines: Timelines | null;
  /** Asks again after an `error`. */
  retry: () => void;
};

// Shared by every hook on the page. A neighborhood that loaded stays here, so selecting a building there again
// costs nothing; a failure is not kept, so the next ask goes to the network again.
const loaded = new Map<string, Timelines>();
const inFlight = new Map<string, Promise<Timelines>>();

/** Forgets every neighborhood, as if the page had just loaded. For tests, which share one page. */
export function clearTimelinesCache(): void {
  loaded.clear();
  inFlight.clear();
}

function request(slug: string): Promise<Timelines> {
  const pending = inFlight.get(slug);
  if (pending) return pending;
  const started = loadTimelines(slug)
    .then((timelines) => {
      loaded.set(slug, timelines);
      return timelines;
    })
    .finally(() => inFlight.delete(slug));
  inFlight.set(slug, started);
  return started;
}

/**
 * The timelines of one neighborhood (`nb`, the slug a selected building carries), loaded on demand from
 * `timelines/<nb>.json`. `null` is idle. Only the answer for the current `nb` is ever shown, whatever order the
 * answers arrive in.
 */
export function useTimelines(nb: string | null): TimelinesState {
  // Each retry is a new attempt; a failure belongs to the attempt that met it.
  const [attempt, setAttempt] = useState(0);
  const [failedAttempt, setFailedAttempt] = useState<number | null>(null);
  // Set when a request ends, so the hook renders again and reads the cache.
  const [, setArrivals] = useState(0);

  // Another neighborhood forgets the failure of the last one, so coming back to it asks again.
  const [shownNb, setShownNb] = useState(nb);
  if (shownNb !== nb) {
    setShownNb(nb);
    setFailedAttempt(null);
  }

  useEffect(() => {
    if (nb === null) return;
    if (loaded.has(nb)) {
      // It finished after this render was drawn but before this effect ran, when nothing was listening for it
      // (an abandoned request that is not ours any more). The render saw "loading", so draw again to read the cache.
      setArrivals((count) => count + 1);
      return;
    }
    let current = true;
    request(nb).then(
      () => {
        if (current) setArrivals((count) => count + 1);
      },
      () => {
        if (current) setFailedAttempt(attempt);
      },
    );
    return () => {
      current = false;
    };
  }, [nb, attempt]);

  const retry = useCallback(() => setAttempt((count) => count + 1), []);

  if (nb === null) return { status: 'idle', timelines: null, retry };
  const timelines = loaded.get(nb);
  if (timelines) return { status: 'ready', timelines, retry };
  if (failedAttempt === attempt) return { status: 'error', timelines: null, retry };
  return { status: 'loading', timelines: null, retry };
}
