import type { Neighborhood } from '../data/types';

/** Height of each half of the strip: arrival bars grow up from the baseline, departure bars down. */
export const TURNOVER_HALF_HEIGHT_PX = 22;

export type TurnoverRow = { year: number; arrivals: number; departures: number };

/**
 * Tenants registered and closed per year, summed from the neighborhood summaries in neighborhoods.json (the
 * counts follow the rules of docs/bundle-contract.md, the same as the building year codes). `scope` is a
 * neighborhood slug, or null for all of them. With `storefrontOnly` it sums the storefront counts. One zero-filled
 * row for every year from the first to the last year the summed neighborhoods have; none when there are none.
 */
export function turnoverFromNeighborhoods(
  neighborhoods: readonly Neighborhood[],
  scope: string | null,
  storefrontOnly: boolean,
): TurnoverRow[] {
  const summed = scope === null ? neighborhoods : neighborhoods.filter(({ slug }) => slug === scope);
  const years = summed.flatMap((neighborhood) => neighborhood.years.map(({ year }) => year));
  if (years.length === 0) return [];
  const firstYear = Math.min(...years);
  const rows: TurnoverRow[] = Array.from({ length: Math.max(...years) - firstYear + 1 }, (_, index) => ({
    year: firstYear + index,
    arrivals: 0,
    departures: 0,
  }));
  for (const { years: neighborhoodYears } of summed) {
    for (const row of neighborhoodYears) {
      const total = rows[row.year - firstYear];
      if (!total) continue;
      total.arrivals += storefrontOnly ? row.storefront_arrivals : row.arrivals;
      total.departures += storefrontOnly ? row.storefront_departures : row.departures;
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
