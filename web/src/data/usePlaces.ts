import { useCallback, useEffect, useRef, useState } from 'react';
import type { PlaceRow } from '../lib/places';
import { loadPlaces } from './load';
import type { PlacesInfo } from './types';

export type PlacesState = {
  status: 'idle' | 'loading' | 'ready' | 'error';
  /** Every place of the bundle, in file order; null until `ready`. */
  rows: PlaceRow[] | null;
  /** Asks again after an `error`; does nothing in any other state. */
  retry: () => void;
};

type Answer = Pick<PlacesState, 'status' | 'rows'>;

/**
 * The places of the bundle, loaded once: the first time they are `wanted` and the bundle has places (`info` from
 * `meta.places`). Nothing is fetched before that, nor for a bundle without places. Switching them off keeps the rows,
 * and switching them on again never asks twice. A failure is not kept: only `retry()` asks again, and the next
 * attempt goes to the network. An answer that arrives after unmount is ignored. `retry` keeps its identity.
 */
export function usePlaces(info: PlacesInfo | undefined, wanted: boolean): PlacesState {
  const [answer, setAnswer] = useState<Answer>({ status: 'idle', rows: null });
  // What the callbacks read, because they must not change identity with the state.
  const phase = useRef<Answer['status']>('idle');
  const latestInfo = useRef(info);
  const mounted = useRef(true);

  useEffect(() => {
    latestInfo.current = info;
  });

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const enter = useCallback((next: Answer) => {
    phase.current = next.status;
    setAnswer(next);
  }, []);

  const request = useCallback(() => {
    const current = latestInfo.current;
    if (!current) return;
    enter({ status: 'loading', rows: null });
    loadPlaces(current).then(
      (rows) => {
        if (mounted.current) enter({ status: 'ready', rows });
      },
      () => {
        if (mounted.current) enter({ status: 'error', rows: null });
      },
    );
  }, [enter]);

  const hasInfo = info !== undefined;
  useEffect(() => {
    if (wanted && hasInfo && phase.current === 'idle') request();
  }, [wanted, hasInfo, request]);

  const retry = useCallback(() => {
    if (phase.current === 'error') request();
  }, [request]);

  return { ...answer, retry };
}
