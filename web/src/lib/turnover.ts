import type { Timelines } from '../data/types';
import { isStorefront } from './storefront';

/** Height of each half of the strip: arrival bars grow up from the baseline, departure bars down. */
export const TURNOVER_HALF_HEIGHT_PX = 22;

export type TurnoverRow = { year: number; arrivals: number; departures: number };

/**
 * Tenants registered and closed per year, one zero-filled row for every year from `firstYear` to `lastYear`.
 * Same rules as the building year codes in docs/bundle-contract.md: an arrival has `start === year`, a
 * departure has `end === year`, and administratively closed rows (dates unclear) count for neither. With
 * `storefrontOnly`, rows that are not storefronts count for neither either.
 */
export function turnoverByYear(
  timelines: Timelines,
  firstYear: number,
  lastYear: number,
  storefrontOnly = false,
): TurnoverRow[] {
  const rows: TurnoverRow[] = [];
  for (let year = firstYear; year <= lastYear; year += 1) rows.push({ year, arrivals: 0, departures: 0 });
  for (const tenants of Object.values(timelines)) {
    for (const tenant of tenants) {
      const { start, end, status } = tenant;
      if (status === 'closed_unknown' || (storefrontOnly && !isStorefront(tenant))) continue;
      const arrival = start === null ? undefined : rows[start - firstYear];
      if (arrival) arrival.arrivals += 1;
      const departure = end === null ? undefined : rows[end - firstYear];
      if (departure) departure.departures += 1;
    }
  }
  return rows;
}

/**
 * One year in words, for the strip's hover title and the slider's `aria-valuetext`, so a mouse user and a screen
 * reader user are told the same thing.
 */
export function turnoverSummary(row: TurnoverRow): string {
  return `${row.year}: ${row.arrivals} registered, ${row.departures} closed`;
}

/** The largest arrival or departure count of any year; at least 1 so it is always safe to divide by. */
export function turnoverScale(rows: readonly TurnoverRow[]): number {
  let largest = 1;
  for (const { arrivals, departures } of rows) largest = Math.max(largest, arrivals, departures);
  return largest;
}

/** Bar height in pixels: none for 0, the full half height for `max`, and never less than 2 px otherwise. */
export function barHeightPx(count: number, max: number, halfHeightPx: number): number {
  if (count <= 0) return 0;
  return Math.max(2, Math.round((count / max) * halfHeightPx));
}

/** Where column `index` of `count` sits between the first (0) and last (1) slider thumb position. */
export function columnFraction(index: number, count: number): number {
  return count > 1 ? index / (count - 1) : 0.5;
}
