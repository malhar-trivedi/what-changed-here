import { useId, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import type { SearchIndexState } from '../data/useSearchIndex';
import type { Selection } from '../data/types';
import { MIN_QUERY_LENGTH, searchAddresses, type SearchRow } from '../lib/search';

type Props = {
  /** The address index; it loads on the first focus of the box. */
  index: SearchIndexState;
  /** The id of the selected building, or null for none. An address the box shows for a choice goes when this stops being that building. */
  selectedId: string | null;
  /** The building the user chose. */
  onSelect: (selection: Selection) => void;
};

/**
 * A box that finds a building by its address. It is a combobox: the input keeps the keyboard focus, the arrow keys
 * move the active option (`aria-activedescendant`), and the options themselves are never tab stops.
 */
export function AddressSearch({ index: { status, index, load, retry }, selectedId, onSelect }: Props) {
  const listboxId = useId();
  const optionIdPrefix = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  // The building whose address is in the box, or null when the text is the user's own typing.
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [seenSelectedId, setSeenSelectedId] = useState(selectedId);
  // Whether the list is wanted; it also needs enough text to search for (below).
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  // Whether there is something to show under the box, and which of the two it is: the options, or a message about
  // the index. The options are the only content of the listbox; a message goes in the status element beside it.
  const showList = open && text.trim().length >= MIN_QUERY_LENGTH;
  const showOptions = showList && status === 'ready';
  const matches = useMemo(() => (index ? searchAddresses(index, text) : []), [index, text]);
  const active = activeIndex !== null && activeIndex < matches.length ? activeIndex : null;
  const optionId = (position: number) => `${optionIdPrefix}-${position}`;

  const close = () => {
    setOpen(false);
    setActiveIndex(null);
  };

  // When the selection moves to another building, or to none, an address that was put in the box for a choice no
  // longer matches the panel, so it goes. Typed text is not touched. The parent makes the chosen building the selection
  // in the same update as the choice, so that building arriving as the selection changes nothing.
  if (seenSelectedId !== selectedId) {
    setSeenSelectedId(selectedId);
    if (chosenId !== null && selectedId !== chosenId) {
      setChosenId(null);
      setText('');
      close();
    }
  }

  const choose = ([label, id, nb, cx, cy]: SearchRow) => {
    onSelect({ id, nb, cx, cy });
    setText(label);
    setChosenId(id);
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
        aria-expanded={showOptions}
        aria-controls={showOptions ? listboxId : undefined}
        aria-activedescendant={showOptions && active !== null ? optionId(active) : undefined}
        placeholder="Search address"
        autoComplete="off"
        spellCheck={false}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setChosenId(null);
          setOpen(true);
          setActiveIndex(null);
        }}
        onFocus={() => {
          if (status === 'idle') load();
        }}
        onKeyDown={handleKeyDown}
      />
      {showOptions && (
        // A press on the list must not take the focus from the input, or the list would close before the click lands.
        <ul id={listboxId} role="listbox" className="address-list" aria-label="Addresses" onMouseDown={(event) => event.preventDefault()}>
          {matches.length === 0 && <Notice>No matching address</Notice>}
          {matches.map((row, position) => (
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
      {/* A message about the index, outside the listbox, which holds options only. The element stays in the page, so a screen reader hears what is put in it. */}
      <div role="status" className="address-status">
        {showList && status !== 'ready' && status !== 'error' && <p className="address-notice">Loading addresses…</p>}
        {showList && status === 'error' && (
          <>
            <p className="address-notice">Search is unavailable.</p>
            <div className="address-retry">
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
            </div>
          </>
        )}
      </div>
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
