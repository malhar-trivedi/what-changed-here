import { useEffect, useRef } from 'react';
import { PLACE_GROUPS, formatPhone, phoneHref, websiteHref, websiteLabel, type PlaceRow } from '../lib/places';
import { useEscapeKey } from '../lib/useEscapeKey';

type Props = {
  /** The place, as its row of places.json has it. */
  row: PlaceRow;
  /** The Overture release the places come from. */
  release: string;
  /**
   * Where the place stands among the places at its spot, as the map shows them: its 1-based position and how many there
   * are. Null, or a count of 1, shows no stepper.
   */
  stack: { position: number; count: number } | null;
  /** Asks for the next place at the spot (1) or the previous one (-1); the parent wraps around at the ends. */
  onStep: (delta: 1 | -1) => void;
  onClose: () => void;
};

/** The text of an optional field, or null when it is missing or blank. */
const textOf = (value: string | null): string | null => value?.trim() || null;

/**
 * The details of a selected place, in the slot of the building panel. Every field comes from the data, so it is
 * rendered as text; only a web address and a phone number with digits become links. A missing field is left out. Many
 * businesses share one point (the same building), and a click can open only one of them, so a spot with several places
 * gets a stepper that goes through them all. It is a plain pair of buttons, which stay the focused element while the
 * parent hands the card the next row.
 */
export function PlaceCard({ row, release, stack, onStep, onClose }: Props) {
  const [, , groupId, name, categoryText, addressText, phoneText, websiteText] = row;
  const group = PLACE_GROUPS.find(({ id }) => id === groupId);
  const category = textOf(categoryText);
  const address = textOf(addressText);
  const phone = textOf(phoneText);
  const website = textOf(websiteText);
  const tel = phone === null ? null : phoneHref(phone);
  const href = website === null ? null : websiteHref(website);
  useEscapeKey(onClose);
  // Another place starts at the top of its text, not where the last one was scrolled to.
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [row]);
  return (
    <aside className="place-card" aria-label="Place details">
      <header className="place-card-header">
        <div>
          <h2 className="place-card-name">{name}</h2>
          {(group || category) && (
            <p className="place-card-kind">
              {group && (
                <>
                  <span className="place-dot" data-group={group.id} aria-hidden="true" />
                  <span>{group.label}</span>
                </>
              )}
              {group && category && <span aria-hidden="true">·</span>}
              {category && <span>{category}</span>}
            </p>
          )}
        </div>
        <button type="button" className="close-button" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </header>
      {stack && stack.count > 1 && (
        <div className="place-card-stepper">
          <button type="button" className="place-card-step" aria-label="Previous place at this spot" onClick={() => onStep(-1)}>
            ‹
          </button>
          <p className="place-card-stack" aria-live="polite">{`${stack.position} of ${stack.count} at this spot`}</p>
          <button type="button" className="place-card-step" aria-label="Next place at this spot" onClick={() => onStep(1)}>
            ›
          </button>
        </div>
      )}
      <div className="place-card-body" ref={bodyRef}>
        {address && <p className="place-card-line">{address}</p>}
        {phone && (
          <p className="place-card-line">
            {tel ? (
              <a className="place-card-link" href={tel}>
                {formatPhone(phone)}
              </a>
            ) : (
              phone
            )}
          </p>
        )}
        {website && (
          <p className="place-card-line">
            {href ? (
              <a className="place-card-link" href={href} target="_blank" rel="noopener noreferrer">
                {websiteLabel(website)}
              </a>
            ) : (
              websiteLabel(website)
            )}
          </p>
        )}
        <p className="place-card-source">{`From Overture Maps, release ${release}. Shown for today, not for the selected year.`}</p>
      </div>
    </aside>
  );
}
