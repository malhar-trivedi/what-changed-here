import { useSyncExternalStore } from 'react';
import { isNarrowWidth } from './viewport';

function subscribe(onChange: () => void): () => void {
  window.addEventListener('resize', onChange);
  return () => window.removeEventListener('resize', onChange);
}

const getSnapshot = (): boolean => isNarrowWidth(window.innerWidth);

/** True while the window is narrower than the phone breakpoint; follows resizes. */
export function useIsNarrow(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot);
}
