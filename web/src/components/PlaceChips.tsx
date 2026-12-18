import type { PLACE_GROUPS } from '../lib/places';

type Props = {
  /** The groups of places, each with its id, label and color. A chip is made for each, after All. */
  groups: typeof PLACE_GROUPS;
  /** The group shown on the map, or null for all of them. */
  activeGroup: number | null;
  /** The user chose a group (its id), or All (null). */
  onGroupChange: (group: number | null) => void;
  /** Whether the places are shown. Off, only the toggle stays. */
  visible: boolean;
  onVisibleChange: (visible: boolean) => void;
  /** Whether the places have arrived: the row says that they load, or that they could not. */
  status: 'loading' | 'ready' | 'error';
  /** Asks again for the places after an `error`. */
  onRetry: () => void;
};

/**
 * One row at the top right of the map: the Places toggle, then, while it is on, All and a chip for each group. The
 * chip is the legend of the dots, so each carries the color of its group. While the places load, or when they could
 * not be loaded, the row says so in place of the groups, which would have nothing to show and would make the row too
 * long for the room it has; the buildings map works either way.
 */
export function PlaceChips({ groups, activeGroup, onGroupChange, visible, onVisibleChange, status, onRetry }: Props) {
  return (
    <div className="place-chips" role="group" aria-label="Places on the map">
      <button type="button" className="place-chip place-toggle" aria-pressed={visible} onClick={() => onVisibleChange(!visible)}>
        <span className="place-toggle-icon" aria-hidden="true" />
        Places
      </button>
      {visible && (
        <>
          {/* Always there, so that a change of its text is read out. */}
          <span className="place-chips-status" role="status">
            {status === 'loading' && 'Loading places…'}
            {status === 'error' && (
              <>
                {'Places are unavailable. '}
                <button type="button" className="place-chips-retry" onClick={onRetry}>
                  Retry
                </button>
              </>
            )}
          </span>
          {status === 'ready' && (
            <>
              <button type="button" className="place-chip" aria-pressed={activeGroup === null} onClick={() => onGroupChange(null)}>
                All
              </button>
              {groups.map(({ id, label }) => (
                <button key={id} type="button" className="place-chip" aria-pressed={activeGroup === id} onClick={() => onGroupChange(id)}>
                  <span className="place-dot" data-group={id} aria-hidden="true" />
                  {label}
                </button>
              ))}
            </>
          )}
        </>
      )}
    </div>
  );
}
