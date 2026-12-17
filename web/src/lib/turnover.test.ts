import type { Neighborhood, NeighborhoodYear } from '../data/types';
import {
  barHeightPx,
  columnFraction,
  turnoverFromNeighborhoods,
  turnoverScale,
  turnoverSummary,
  type TurnoverRow,
} from './turnover';

const yearRow = (
  year: number,
  arrivals: number,
  departures: number,
  storefront_arrivals = arrivals,
  storefront_departures = departures,
): NeighborhoodYear => ({ year, arrivals, departures, storefront_arrivals, storefront_departures });

const neighborhood = (slug: string, years: NeighborhoodYear[]): Neighborhood => ({
  slug,
  name: slug,
  bbox: [0, 0, 1, 1],
  buildings: 1,
  tenants: 1,
  years,
});

// Two neighborhoods over 2014 to 2016. Alpha has landlords in 2015 (all counts exceed the storefront counts).
const alpha = neighborhood('alpha', [yearRow(2014, 1, 0), yearRow(2015, 5, 2, 3, 1), yearRow(2016, 0, 4, 0, 3)]);
const beta = neighborhood('beta', [yearRow(2014, 2, 1), yearRow(2015, 1, 0), yearRow(2016, 7, 6, 6, 5)]);

describe('turnoverFromNeighborhoods', () => {
  it('sums every neighborhood for the whole city, one row per year in order', () => {
    expect(turnoverFromNeighborhoods([alpha, beta], null, false)).toEqual([
      { year: 2014, arrivals: 3, departures: 1 },
      { year: 2015, arrivals: 6, departures: 2 },
      { year: 2016, arrivals: 7, departures: 10 },
    ]);
  });

  it('counts only storefront tenants with the storefront switch on', () => {
    expect(turnoverFromNeighborhoods([alpha, beta], null, true)).toEqual([
      { year: 2014, arrivals: 3, departures: 1 },
      { year: 2015, arrivals: 4, departures: 1 },
      { year: 2016, arrivals: 6, departures: 8 },
    ]);
  });

  it('takes the counts of one neighborhood when given its slug', () => {
    expect(turnoverFromNeighborhoods([alpha, beta], 'beta', false)).toEqual([
      { year: 2014, arrivals: 2, departures: 1 },
      { year: 2015, arrivals: 1, departures: 0 },
      { year: 2016, arrivals: 7, departures: 6 },
    ]);
    expect(turnoverFromNeighborhoods([alpha, beta], 'alpha', true)).toEqual([
      { year: 2014, arrivals: 1, departures: 0 },
      { year: 2015, arrivals: 3, departures: 1 },
      { year: 2016, arrivals: 0, departures: 3 },
    ]);
  });

  it('has no rows for a slug that is not there, and none for no neighborhoods', () => {
    expect(turnoverFromNeighborhoods([alpha, beta], 'nowhere', false)).toEqual([]);
    expect(turnoverFromNeighborhoods([], null, false)).toEqual([]);
  });

  it('runs from the first year to the last year present, zero-filling years a neighborhood has no row for', () => {
    const early = neighborhood('early', [yearRow(2014, 1, 1), yearRow(2015, 2, 2)]);
    const late = neighborhood('late', [yearRow(2016, 4, 4), yearRow(2017, 5, 5)]);
    const rows: TurnoverRow[] = turnoverFromNeighborhoods([early, late], null, false);
    expect(rows).toEqual([
      { year: 2014, arrivals: 1, departures: 1 },
      { year: 2015, arrivals: 2, departures: 2 },
      { year: 2016, arrivals: 4, departures: 4 },
      { year: 2017, arrivals: 5, departures: 5 },
    ]);
  });

  it('spans only the neighborhoods it sums', () => {
    const early = neighborhood('early', [yearRow(2014, 1, 1)]);
    const late = neighborhood('late', [yearRow(2016, 4, 4)]);
    expect(turnoverFromNeighborhoods([early, late], 'late', false)).toEqual([{ year: 2016, arrivals: 4, departures: 4 }]);
  });

  it('does not change the neighborhoods it is given', () => {
    const before = structuredClone([alpha, beta]);
    turnoverFromNeighborhoods([alpha, beta], null, false);
    expect([alpha, beta]).toEqual(before);
  });
});

describe('turnoverScale', () => {
  it('is the largest arrival or departure count of any year', () => {
    expect(
      turnoverScale([
        { year: 2014, arrivals: 4, departures: 9 },
        { year: 2015, arrivals: 12, departures: 1 },
      ]),
    ).toBe(12);
  });

  it('is at least 1, so empty data never divides by zero', () => {
    expect(turnoverScale([])).toBe(1);
    expect(turnoverScale([{ year: 2014, arrivals: 0, departures: 0 }])).toBe(1);
  });
});

describe('turnoverSummary', () => {
  it('says the year, how many registered and how many closed', () => {
    expect(turnoverSummary({ year: 2020, arrivals: 777, departures: 1101 })).toBe('2020: 777 registered, 1101 closed');
  });

  it('says zero rather than leaving a count out', () => {
    expect(turnoverSummary({ year: 2014, arrivals: 0, departures: 0 })).toBe('2014: 0 registered, 0 closed');
    expect(turnoverSummary({ year: 2019, arrivals: 0, departures: 1 })).toBe('2019: 0 registered, 1 closed');
  });
});

describe('barHeightPx', () => {
  it('is 0 for no tenants and the full half height for the largest count', () => {
    expect(barHeightPx(0, 10, 22)).toBe(0);
    expect(barHeightPx(10, 10, 22)).toBe(22);
  });

  it('scales in between, rounded to whole pixels', () => {
    expect(barHeightPx(5, 10, 22)).toBe(11);
    expect(barHeightPx(3, 10, 22)).toBe(7);
  });

  it('keeps any nonzero count visible, at least 2 px', () => {
    expect(barHeightPx(1, 1000, 22)).toBe(2);
  });
});

describe('columnFraction', () => {
  it('spreads the columns from the first to the last thumb position', () => {
    expect(columnFraction(0, 13)).toBe(0);
    expect(columnFraction(6, 13)).toBe(0.5);
    expect(columnFraction(12, 13)).toBe(1);
  });

  it('puts a lone column in the middle', () => {
    expect(columnFraction(0, 1)).toBe(0.5);
  });
});
