import type { TenantSpan } from '../lib/tenants';
import { spanPercent, yearMarkPercent } from '../lib/tenants';

type Props = {
  span: TenantSpan;
  /** The year selected on the slider. */
  year: number;
  firstYear: number;
  lastYear: number;
};

/** A thin strip under a tenant: a bar over the years it was registered, a mark at the selected year. */
export function YearsTrack({ span, year, firstYear, lastYear }: Props) {
  const { left, width } = spanPercent(span, firstYear, lastYear);
  const barClass = ['years-bar', span.clippedStart && 'years-bar-clipped', span.openEnd && 'years-bar-open']
    .filter(Boolean)
    .join(' ');
  return (
    // Decorative: the text line under the name already says the same.
    <div className="years-track" data-testid="years-track" aria-hidden="true">
      <span className={barClass} data-testid="years-bar" style={{ left: `${left}%`, width: `${width}%` }} />
      <span
        className="years-mark"
        data-testid="years-mark"
        style={{ left: `${yearMarkPercent(year, firstYear, lastYear)}%` }}
      />
    </div>
  );
}
