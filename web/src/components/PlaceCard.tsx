import { PLACE_GROUPS, formatPhone, phoneHref, websiteHref, websiteLabel, type PlaceRow } from '../lib/places';
import { useEscapeKey } from '../lib/useEscapeKey';

type Props = {
  /** The place, as its row of places.json has it. */
  row: PlaceRow;
  /** The Overture release the places come from. */
  release: string;
  onClose: () => void;
};

/** The text of an optional field, or null when it is missing or blank. */
const textOf = (value: string | null): string | null => value?.trim() || null;

/**
 * The details of a selected place, in the slot of the building panel. Every field comes from the data, so it is
 * rendered as text; only a web address and a phone number with digits become links. A missing field is left out.
 */
export function PlaceCard({ row, release, onClose }: Props) {
  const [, , groupId, name, categoryText, addressText, phoneText, websiteText] = row;
  const group = PLACE_GROUPS.find(({ id }) => id === groupId);
  const category = textOf(categoryText);
  const address = textOf(addressText);
  const phone = textOf(phoneText);
  const website = textOf(websiteText);
  const tel = phone === null ? null : phoneHref(phone);
  const href = website === null ? null : websiteHref(website);
  useEscapeKey(onClose);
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
      <div className="place-card-body">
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
