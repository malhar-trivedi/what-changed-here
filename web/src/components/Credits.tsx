import { Fragment, useEffect, useId, useRef, useState } from 'react';

type Props = {
  /** `meta.registry_as_of` of the bundle: the day the business registry was downloaded. */
  registryAsOf: string;
  /** `meta.overture_release` of the bundle: the Overture Maps release the buildings, places and addresses come from. */
  overtureRelease: string;
};

// The attribution the data licenses ask for, always on screen: Overture Maps, OpenStreetMap (whose license asks for a
// notice that makes people aware of it) and DataSF (public domain, credited anyway).
const SOURCES = [
  { name: '© Overture Maps Foundation', href: 'https://overturemaps.org' },
  { name: '© OpenStreetMap contributors', href: 'https://www.openstreetmap.org/copyright' },
  {
    name: 'DataSF',
    href: 'https://data.sfgov.org/Economy-and-Community/Registered-Business-Locations-San-Francisco/g8m3-pdis',
  },
] as const;

/**
 * The credits chip at the bottom right of the screen: the three sources on one line that is always there, and a button
 * that opens a card about the data. The card opens upward over the map. Escape and a press anywhere outside close it.
 */
export function Credits({ registryAsOf, overtureRelease }: Props) {
  const [open, setOpen] = useState(false);
  const cardId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Only while the card is open. The Escape is taken in the capture phase and marked as handled, which the building panel
  // and the place card (useEscapeKey) respect: the first Escape shuts the card and leaves them open, the next one is theirs.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      setOpen(false);
      buttonRef.current?.focus();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && rootRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open]);

  return (
    <div className="credits" ref={rootRef}>
      <div className="credits-chip">
        <p className="credits-line">
          {SOURCES.map(({ name, href }, index) => (
            <Fragment key={href}>
              {index > 0 && <span aria-hidden="true"> · </span>}
              <a className="credits-link" href={href} target="_blank" rel="noopener noreferrer">
                {name}
              </a>
            </Fragment>
          ))}
        </p>
        <button
          ref={buttonRef}
          type="button"
          className="credits-toggle"
          aria-expanded={open}
          aria-controls={open ? cardId : undefined}
          onClick={() => setOpen((current) => !current)}
        >
          About this data
        </button>
      </div>
      {open && (
        <section id={cardId} className="credits-card" aria-label="About this data">
          <p>{`Business registrations: DataSF, Registered Business Locations (public domain), as of ${registryAsOf}.`}</p>
          <p>
            {`Buildings, places and addresses: Overture Maps Foundation, release ${overtureRelease}. Overture includes OpenStreetMap data, © OpenStreetMap contributors, available under the ODbL.`}
          </p>
          <p>Basemap: OpenFreeMap, © OpenMapTiles, © OpenStreetMap contributors.</p>
          <p>
            {"Registration dates are registrations, not openings. The dots show Overture's current places and ignore the year."}
          </p>
        </section>
      )}
    </div>
  );
}
