import type { CSSProperties } from 'react';
import {
  TURNOVER_HALF_HEIGHT_PX,
  barHeightPx,
  columnFraction,
  turnoverScale,
  type TurnoverRow,
} from '../lib/turnover';

type Props = {
  rows: readonly TurnoverRow[];
  /** The year selected on the slider. */
  year: number;
};

/** Registrations (up, teal) and closures (down, coral) per year, so a dip like 2020 shows before dragging. */
export function TurnoverStrip({ rows, year }: Props) {
  const first = rows[0];
  const last = rows[rows.length - 1];
  if (!first || !last) return null;
  const scale = turnoverScale(rows);
  const style = { height: TURNOVER_HALF_HEIGHT_PX * 2, '--steps': Math.max(rows.length - 1, 1) } as CSSProperties;

  return (
    <div
      className="turnover-strip"
      role="img"
      aria-label={`Registrations and closures per year, ${first.year} to ${last.year}`}
      style={style}
    >
      {rows.map((row, index) => (
        <div
          key={row.year}
          className="turnover-col"
          data-testid="turnover-col"
          data-year={row.year}
          data-selected={row.year === year}
          title={`${row.year}: ${row.arrivals} registered, ${row.departures} closed`}
          style={{ '--at': columnFraction(index, rows.length) } as CSSProperties}
        >
          <div className="turnover-half turnover-half-up">
            <span
              className="turnover-bar turnover-arrivals"
              data-testid="turnover-arrivals"
              style={{ height: barHeightPx(row.arrivals, scale, TURNOVER_HALF_HEIGHT_PX) }}
            />
          </div>
          <div className="turnover-half turnover-half-down">
            <span
              className="turnover-bar turnover-departures"
              data-testid="turnover-departures"
              style={{ height: barHeightPx(row.departures, scale, TURNOVER_HALF_HEIGHT_PX) }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
