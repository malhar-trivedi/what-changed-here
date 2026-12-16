import type { Meta } from '../data/types';

export const DEFAULT_YEAR = 2020;

/** Name of the building property holding the year code for `year`. */
export function yearProperty(year: number): `y${number}` {
  return `y${year}`;
}

/** Name of the building property holding the year code for `year` over storefront tenants only. */
export function storefrontYearProperty(year: number): `s${number}` {
  return `s${year}`;
}

/** The year the slider starts on, kept inside the range the data covers. */
export function initialYear(meta: Pick<Meta, 'first_year' | 'last_year'>): number {
  return Math.min(Math.max(DEFAULT_YEAR, meta.first_year), meta.last_year);
}
