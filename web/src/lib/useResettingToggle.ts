import { useState } from 'react';

const sameValues = (a: readonly unknown[], b: readonly unknown[]): boolean =>
  a.length === b.length && a.every((value, index) => Object.is(value, b[index]));

/**
 * A boolean that starts off and flips when toggled, and goes back off whenever any value in `scope`
 * changes (compared by identity). Used so an expanded section closes again when the building or the
 * year changes.
 */
export function useResettingToggle(scope: readonly unknown[]): [boolean, () => void] {
  const [state, setState] = useState({ scope, open: false });
  const open = sameValues(state.scope, scope) && state.open;
  // Adjusting state while rendering: React re-renders this component at once with the new state.
  if (!sameValues(state.scope, scope)) setState({ scope, open: false });
  return [open, () => setState({ scope, open: !open })];
}
