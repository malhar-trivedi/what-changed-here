import { useId } from 'react';
import { LEGEND_ROWS, coverageNote, legendHeading } from '../lib/legend';
import { useIsNarrow } from '../lib/useIsNarrow';
import { useResettingToggle } from '../lib/useResettingToggle';
import { StorefrontToggle } from './StorefrontToggle';

type Props = {
  year: number;
  /** `meta.area` of the bundle: `san-francisco` or an area such as `mission`. */
  area: string;
  /** The selected building; picking another one folds an open phone legend away. */
  selectedId: string | null;
  /** Whether the map and the panel show storefront businesses only. */
  storefrontOnly: boolean;
  onStorefrontOnlyChange: (storefrontOnly: boolean) => void;
};

/** What the building colors mean in the selected year, what area the data covers, and the storefront switch. */
export function Legend({ year, area, selectedId, storefrontOnly, onStorefrontOnlyChange }: Props) {
  const narrow = useIsNarrow();
  const [open, toggleOpen] = useResettingToggle([selectedId]);
  const cardId = useId();
  // Wide screens always show the card; on a phone it hides behind a button until asked for.
  const expanded = !narrow || open;

  return (
    <div className="legend">
      {narrow && (
        <button
          type="button"
          className="legend-toggle"
          aria-expanded={open}
          aria-controls={expanded ? cardId : undefined}
          onClick={toggleOpen}
        >
          Legend
        </button>
      )}
      {expanded && (
        <section id={cardId} className="legend-card" aria-label="Legend">
          <h2 className="legend-heading">{legendHeading(year)}</h2>
          {storefrontOnly && (
            <p className="legend-caption" aria-hidden="true">
              Storefront businesses only
            </p>
          )}
          <ul className="legend-rows">
            {LEGEND_ROWS.map(({ color, label, opacity }) => (
              <li key={label} className="legend-row legend-chip">
                <span
                  className="legend-swatch"
                  data-testid="legend-swatch"
                  style={{ backgroundColor: color, opacity }}
                />
                {label}
              </li>
            ))}
          </ul>
          <StorefrontToggle checked={storefrontOnly} onChange={onStorefrontOnlyChange} />
          <p className="legend-note">{coverageNote(area)}</p>
        </section>
      )}
    </div>
  );
}
