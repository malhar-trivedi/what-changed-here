import { useId, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import type { SearchIndexState } from '../data/useSearchIndex';
import type { Selection } from '../data/types';
import { MIN_QUERY_LENGTH, searchAddresses, type SearchRow } from '../lib/search';

type Props = {
  /** The address index; it loads on the first focus of the box. */
  index: SearchIndexState;
  /** The building the user chose. */
  onSelect: (selection: Selection) => void;
};

/**
 * A box that finds a building by its address. It is a combobox: the input keeps the keyboard focus, the arrow keys
 * move the active option (`aria-activedescendant`), and the options themselves are never tab stops.
 */
export function AddressSearch({ index: { status, index, load, retry }, onSelect }: Props) {
  const listboxId = useId();
  const optionIdPrefix = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  // Whether the list is wanted; it also needs enough text to search for (below).
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const showList = open && text.trim().length >= MIN_QUERY_LENGTH;
  const matches = useMemo(() => (index ? searchAddresses(index, text) : []), [index, text]);
  const active = activeIndex !== null && activeIndex < matches.length ? activeIndex : null;
  const optionId = (position: number) => `${optionIdPrefix}-${position}`;

  const close = () => {
    setOpen(false);
    setActiveIndex(null);
  };

  const choose = ([label, id, nb, cx, cy]: SearchRow) => {
    onSelect({ id, nb, cx, cy });
    setText(label);
    close();
  };

  // Reads the latest position, not the one this render drew, so a fast key repeat loses no step.
  const move = (step: 1 | -1) => {
    if (matches.length === 0) return;
    setActiveIndex((current) => {
      if (current === null || current >= matches.length) return step === 1 ? 0 : matches.length - 1;
      return (current + step + matches.length) % matches.length;
    });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (text.trim().length < MIN_QUERY_LENGTH) return;
      event.preventDefault();
      setOpen(true);
      move(event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Enter') {
      const row = matches[active ?? 0];
      if (!showList || !row) return;
      event.preventDefault();
      choose(row);
    } else if (event.key === 'Escape' && showList) {
      // The list was the thing to close: the building panel's own Escape must not close too.
      event.preventDefault();
      close();
    }
  };

  // Focus may move from the box to the Retry button and stay inside; leaving both closes the list.
  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) close();
  };

  return (
    <div className="address-search" onBlur={handleBlur}>
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        className="address-input"
        aria-label="Search address"
        aria-autocomplete="list"
        aria-expanded={showList}
        aria-controls={showList ? listboxId : undefined}
        aria-activedescendant={showList && active !== null ? optionId(active) : undefined}
        placeholder="Search address"
        autoComplete="off"
        spellCheck={false}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setOpen(true);
          setActiveIndex(null);
        }}
        onFocus={() => {
          if (status === 'idle') load();
        }}
        onKeyDown={handleKeyDown}
      />
      {showList && (
        // A press on the list must not take the focus from the input, or the list would close before the click lands.
        <ul id={listboxId} role="listbox" className="address-list" aria-label="Addresses" onMouseDown={(event) => event.preventDefault()}>
          {(status === 'idle' || status === 'loading') && <Notice>Loading addresses…</Notice>}
          {status === 'error' && (
            <>
              <Notice>Search is unavailable.</Notice>
              <li role="presentation" className="address-retry">
                <button
                  type="button"
                  className="address-retry-button"
                  onClick={() => {
                    retry();
                    inputRef.current?.focus();
                  }}
                >
                  Retry
                </button>
              </li>
            </>
          )}
          {status === 'ready' && matches.length === 0 && <Notice>No matching address</Notice>}
          {status === 'ready' &&
            matches.map((row, position) => (
              <li
                key={row[1]}
                id={optionId(position)}
                role="option"
                className="address-option"
                aria-selected={position === active}
                onClick={() => choose(row)}
              >
                {row[0]}
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}

/** A row that says why there is nothing to pick: a disabled option, which no key or click selects. */
function Notice({ children }: { children: string }) {
  return (
    <li role="option" aria-disabled="true" aria-selected="false" className="address-notice">
      {children}
    </li>
  );
}
