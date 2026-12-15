import { useEffect, useState } from 'react';
import { loadBundle, type Bundle } from './load';

export type BundleState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; bundle: Bundle };

/** Loads the data bundle once when the app starts. */
export function useBundle(): BundleState {
  const [state, setState] = useState<BundleState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    loadBundle().then(
      (bundle) => {
        if (!cancelled) setState({ status: 'ready', bundle });
      },
      (error: unknown) => {
        if (!cancelled) {
          setState({ status: 'error', message: error instanceof Error ? error.message : String(error) });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}
