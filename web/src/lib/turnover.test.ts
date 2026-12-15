import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BuildingCollection, Meta, Tenant, Timelines } from '../data/types';
import { barHeightPx, columnFraction, turnoverByYear, turnoverScale, turnoverSummary } from './turnover';

const tenant = (overrides: Partial<Tenant>): Tenant => ({
  name: 'Tenant',
  address: '',
  start: null,
  end: null,
  status: 'open',
  category: null,
  type: null,
  place: null,
  ...overrides,
});

const rowFor = (rows: ReturnType<typeof turnoverByYear>, year: number) => rows.find((row) => row.year === year);

describe('turnoverByYear', () => {
  it('has one zero-filled row for every year in range, in order', () => {
    expect(turnoverByYear({}, 2014, 2016)).toEqual([
      { year: 2014, arrivals: 0, departures: 0 },
      { year: 2015, arrivals: 0, departures: 0 },
      { year: 2016, arrivals: 0, departures: 0 },
    ]);
  });

  it('counts an arrival in the start year and a departure in the end year', () => {
    const rows = turnoverByYear({ b: [tenant({ start: 2015, end: 2016, status: 'closed' })] }, 2014, 2017);
    expect(rowFor(rows, 2014)).toEqual({ year: 2014, arrivals: 0, departures: 0 });
    expect(rowFor(rows, 2015)).toEqual({ year: 2015, arrivals: 1, departures: 0 });
    expect(rowFor(rows, 2016)).toEqual({ year: 2016, arrivals: 0, departures: 1 });
    expect(rowFor(rows, 2017)).toEqual({ year: 2017, arrivals: 0, departures: 0 });
  });

  it('counts a tenant that arrives and leaves in the same year as both', () => {
    const rows = turnoverByYear({ b: [tenant({ start: 2015, end: 2015, status: 'closed' })] }, 2014, 2016);
    expect(rowFor(rows, 2015)).toEqual({ year: 2015, arrivals: 1, departures: 1 });
  });

  it('adds up tenants, not buildings, across every building', () => {
    const timelines: Timelines = {
      a: [tenant({ start: 2015 }), tenant({ start: 2015 })],
      b: [tenant({ start: 2015 }), tenant({ start: 2014, end: 2015, status: 'closed' })],
    };
    expect(rowFor(turnoverByYear(timelines, 2014, 2016), 2015)).toEqual({ year: 2015, arrivals: 3, departures: 1 });
  });

  it('leaves administratively closed rows out of both counts, as the map codes do', () => {
    const timelines: Timelines = { b: [tenant({ start: 2015, end: null, status: 'closed_unknown' })] };
    expect(turnoverByYear(timelines, 2014, 2016).every((row) => row.arrivals === 0 && row.departures === 0)).toBe(true);
  });

  it('ignores null dates and dates outside the range', () => {
    const timelines: Timelines = {
      b: [
        tenant({ start: null }),
        tenant({ start: 2010, end: 2030, status: 'closed' }),
        tenant({ start: 2013, end: 2013, status: 'closed' }),
      ],
    };
    const rows = turnoverByYear(timelines, 2014, 2016);
    expect(rows).toHaveLength(3);
    expect(rows.every((row) => row.arrivals === 0 && row.departures === 0)).toBe(true);
  });
});

describe('turnoverByYear for storefronts only', () => {
  const timelines: Timelines = {
    a: [
      tenant({ start: 2015, end: 2016, status: 'closed', storefront: true }),
      tenant({ start: 2015, end: 2016, status: 'closed', storefront: false }),
    ],
    b: [tenant({ start: 2015 }), tenant({ start: 2016, storefront: false })],
  };

  it('counts only the storefront tenants, treating a tenant without the field as one', () => {
    const rows = turnoverByYear(timelines, 2014, 2016, true);
    expect(rowFor(rows, 2015)).toEqual({ year: 2015, arrivals: 2, departures: 0 });
    expect(rowFor(rows, 2016)).toEqual({ year: 2016, arrivals: 0, departures: 1 });
  });

  it('counts every tenant when the filter is off, and by default', () => {
    const everyone = [
      { year: 2014, arrivals: 0, departures: 0 },
      { year: 2015, arrivals: 3, departures: 0 },
      { year: 2016, arrivals: 1, departures: 2 },
    ];
    expect(turnoverByYear(timelines, 2014, 2016, false)).toEqual(everyone);
    expect(turnoverByYear(timelines, 2014, 2016)).toEqual(everyone);
  });

  it('still counts administratively closed rows for neither', () => {
    const adminClosed: Timelines = { b: [tenant({ start: 2015, status: 'closed_unknown', storefront: true })] };
    expect(turnoverByYear(adminClosed, 2014, 2016, true).every((row) => row.arrivals === 0 && row.departures === 0)).toBe(
      true,
    );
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

// The strip and the map must tell the same story: they follow one set of rules (docs/bundle-contract.md),
// checked here on the bundle that ships in web/public/data.
describe('against the bundle in public/data', () => {
  const dataDir = join(import.meta.dirname, '..', '..', 'public', 'data');
  const read = <T>(file: string): T => JSON.parse(readFileSync(join(dataDir, file), 'utf8')) as T;
  const meta = read<Meta>('meta.json');
  const buildings = read<BuildingCollection>('buildings.geojson');
  const timelines = read<Timelines>('timelines.json');
  const rows = turnoverByYear(timelines, meta.first_year, meta.last_year);

  const buildingsWithCode = (year: number, codes: number[]): number =>
    buildings.features.filter((feature) => codes.includes(feature.properties[`y${year}`] ?? 0)).length;

  it('has a row for every year of the bundle', () => {
    expect(rows.map((row) => row.year)).toEqual(
      Array.from({ length: meta.last_year - meta.first_year + 1 }, (_, i) => meta.first_year + i),
    );
  });

  it('shows arrivals in exactly the years the map has arrival colors', () => {
    for (const row of rows) {
      const buildingCount = buildingsWithCode(row.year, [1, 3]);
      expect(row.arrivals > 0, `arrivals ${row.year}`).toBe(buildingCount > 0);
      expect(buildingCount, `buildings with arrivals ${row.year}`).toBeLessThanOrEqual(row.arrivals);
    }
  });

  it('shows departures in exactly the years the map has departure colors', () => {
    for (const row of rows) {
      const buildingCount = buildingsWithCode(row.year, [2, 3]);
      expect(row.departures > 0, `departures ${row.year}`).toBe(buildingCount > 0);
      expect(buildingCount, `buildings with departures ${row.year}`).toBeLessThanOrEqual(row.departures);
    }
  });
});
