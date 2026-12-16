import { useCallback, useRef, useState } from 'react';
import type { SearchRow } from '../lib/search';
import { loadSearchIndex } from './load';

export type SearchIndexState = {
  status: 'idle' | 'loading' | 'error' | 'ready';
  /** One row per building with an address; null until `ready`. */
  index: SearchRow[] | null;
  /** Starts the one request for search.json. Does nothing once it has started. */
  load: () => void;
  /** Asks again after an `error`; does nothing in any other state. */
  retry: () => void;
};

type Answer = Pick<SearchIndexState, 'status' | 'index'>;

/**
 * The address index, which is large and loads only when the search box is first used: nothing is fetched until
 * `load()` is called. `load` and `retry` keep their identity from one render to the next.
 */
export function useSearchIndex(): SearchIndexState {
  const [answer, setAnswer] = useState<Answer>({ status: 'idle', index: null });
  // What the callbacks read, because they must not change identity with the state.
  const phase = useRef<Answer['status']>('idle');

  const enter = useCallback((next: Answer) => {
    phase.current = next.status;
    setAnswer(next);
  }, []);

  const request = useCallback(() => {
    enter({ status: 'loading', index: null });
    loadSearchIndex().then(
      (index) => enter({ status: 'ready', index }),
      () => enter({ status: 'error', index: null }),
    );
  }, [enter]);

  const load = useCallback(() => {
    if (phase.current === 'idle') request();
  }, [request]);

  const retry = useCallback(() => {
    if (phase.current === 'error') request();
  }, [request]);

  return { ...answer, load, retry };
}
