import { useId } from 'react';
import type { Neighborhood } from '../data/types';
import { turnoverFromNeighborhoods, turnoverSummary } from '../lib/turnover';

type Props = {
  /** Every neighborhood, as neighborhoods.json lists them: sorted by name. */
  neighborhoods: readonly Neighborhood[];
  /** The slug of the chosen neighborhood, or null for the whole city. */
  scope: string | null;
  year: number;
  /** Counts storefront businesses only, as the turnover strip does. */
  storefrontOnly: boolean;
  /** The user chose a neighborhood (its slug), or the whole city (null). */
  onChange: (scope: string | null) => void;
};

const WHOLE_CITY = 'All of San Francisco';

/** Scopes the turnover strip to one neighborhood or the whole city, and says that scope's numbers for the year. */
export function NeighborhoodPicker({ neighborhoods, scope, year, storefrontOnly, onChange }: Props) {
  const summaryId = useId();
  // The same sums as the strip, so the line and the bar of the selected year always agree.
  const row = turnoverFromNeighborhoods(neighborhoods, scope, storefrontOnly).find((candidate) => candidate.year === year);
  const name = neighborhoods.find(({ slug }) => slug === scope)?.name ?? WHOLE_CITY;

  return (
    <div className="neighborhood-picker">
      <select
        className="neighborhood-select"
        aria-label="Neighborhood"
        aria-describedby={summaryId}
        value={scope ?? ''}
        onChange={(event) => onChange(event.target.value === '' ? null : event.target.value)}
      >
        <option value="">{WHOLE_CITY}</option>
        {neighborhoods.map(({ slug, name: optionName }) => (
          <option key={slug} value={slug}>
            {optionName}
          </option>
        ))}
      </select>
      <p id={summaryId} className="neighborhood-summary">
        {name}, {turnoverSummary(row ?? { year, arrivals: 0, departures: 0 })}
      </p>
    </div>
  );
}
