import { useId, useState } from 'react';
import { LEGEND_ROWS, coverageNote, legendHeading } from '../lib/legend';
import { useIsNarrow } from '../lib/useIsNarrow';

type Props = {
  year: number;
  /** `meta.area` of the bundle, for example `mission`. */
  area: string;
};

/** What the building colors mean in the selected year, and what area the data covers. */
export function Legend({ year, area }: Props) {
  const narrow = useIsNarrow();
  const [open, setOpen] = useState(false);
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
          onClick={() => setOpen((value) => !value)}
        >
          Legend
        </button>
      )}
      {expanded && (
        <section id={cardId} className="legend-card" aria-label="Legend">
          <h2 className="legend-heading">{legendHeading(year)}</h2>
          <ul className="legend-rows">
            {LEGEND_ROWS.map(({ color, label }) => (
              <li key={label} className="legend-row">
                <span className="legend-swatch" data-testid="legend-swatch" style={{ backgroundColor: color }} />
                {label}
              </li>
            ))}
          </ul>
          <p className="legend-note">{coverageNote(area)}</p>
        </section>
      )}
    </div>
  );
}
