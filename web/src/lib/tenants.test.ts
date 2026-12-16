import {
  buildingAddress,
  isSurvivor,
  spanPercent,
  splitTenantsByYear,
  tenantActivity,
  tenantDetailLine,
  tenantSpan,
  tenantYearsText,
  yearMarkPercent,
} from './tenants';
import type { Tenant } from '../data/types';

const tenant = (overrides: Partial<Tenant>): Tenant => ({
  name: 'Example',
  address: '',
  start: null,
  end: null,
  status: 'open',
  category: null,
  type: null,
  place: null,
  ...overrides,
});

describe('tenantYearsText', () => {
  it('open with a start year', () => {
    expect(tenantYearsText(tenant({ status: 'open', start: 1998 }))).toBe('registered since 1998');
  });

  it('open without a start year', () => {
    expect(tenantYearsText(tenant({ status: 'open', start: null }))).toBe('registered, year unknown');
  });

  it('closed with start and end', () => {
    expect(tenantYearsText(tenant({ status: 'closed', start: 2014, end: 2019 }))).toBe('2014 to 2019');
  });

  it('closed without a start year', () => {
    expect(tenantYearsText(tenant({ status: 'closed', start: null, end: 2019 }))).toBe(
      'start unknown to 2019',
    );
  });

  it('closed with the date unknown, with a start year', () => {
    expect(tenantYearsText(tenant({ status: 'closed_unknown', start: 2013 }))).toBe(
      'registered 2013, closed, date unknown',
    );
  });

  it('closed with the date unknown, without a start year', () => {
    expect(tenantYearsText(tenant({ status: 'closed_unknown', start: null }))).toBe(
      'registered, year unknown',
    );
  });
});

describe('tenantDetailLine', () => {
  it('puts the type before the years text, separated by a middle dot', () => {
    expect(tenantDetailLine(tenant({ type: 'Restaurant', status: 'open', start: 1998 }))).toBe(
      'Restaurant · registered since 1998',
    );
    expect(tenantDetailLine(tenant({ type: 'Personal or beauty service', status: 'closed', start: 2014, end: 2019 }))).toBe(
      'Personal or beauty service · 2014 to 2019',
    );
  });

  it('is just the years text when the type is null', () => {
    expect(tenantDetailLine(tenant({ type: null, status: 'open', start: 1998 }))).toBe('registered since 1998');
    expect(tenantDetailLine(tenant({ type: null, status: 'closed_unknown', start: null }))).toBe(
      'registered, year unknown',
    );
  });

  it('ignores the raw category', () => {
    expect(tenantDetailLine(tenant({ category: 'restaurant', type: null, start: 1998 }))).toBe(
      'registered since 1998',
    );
  });
});

describe('buildingAddress', () => {
  const addresses = (...list: string[]) => list.map((address) => tenant({ address }));

  it('keeps the first of several equally short addresses', () => {
    const tenants = [
      tenant({ address: '' }),
      tenant({ address: '2534 MISSION ST San Francisco CA 94110' }),
      tenant({ address: '2536 MISSION ST San Francisco CA 94110' }),
    ];
    expect(buildingAddress(tenants)).toBe('2534 MISSION ST San Francisco CA 94110');
  });

  it('skips blank addresses', () => {
    expect(buildingAddress([tenant({ address: '   ' }), tenant({ address: '1 A ST' })])).toBe('1 A ST');
  });

  it('is null when no tenant has an address', () => {
    expect(buildingAddress([tenant({ address: '' }), tenant({ address: '' })])).toBeNull();
    expect(buildingAddress([])).toBeNull();
  });

  it('takes the shortest address', () => {
    expect(buildingAddress(addresses('3150 18th St San Francisco CA', '3150 18th St', '3150 18th Street SF'))).toBe(
      '3150 18th St',
    );
  });

  it('trims the address it returns and measures it trimmed', () => {
    expect(buildingAddress(addresses('12 B ST', '   1 A ST   '))).toBe('1 A ST');
  });

  it('prefers an address without a unit marker, even a longer one', () => {
    expect(buildingAddress(addresses('3150 18th St #435', '3150 18th St San Francisco CA 94110'))).toBe(
      '3150 18th St San Francisco CA 94110',
    );
  });

  it.each(['#', 'apt', 'unit', 'ste', 'suite', 'fl', 'floor', 'rm', 'room'])('treats %s as a unit marker', (marker) => {
    const plain = '3150 18th St San Francisco CA 94110';
    expect(buildingAddress(addresses(`3150 18th St ${marker} 4`, plain))).toBe(plain);
    expect(buildingAddress(addresses(`3150 18th St ${marker.toUpperCase()} 4`, plain))).toBe(plain);
  });

  it('treats a # glued to the number as a unit marker', () => {
    expect(buildingAddress(addresses('2534 MISSION ST #4', '2534 MISSION ST San Francisco CA'))).toBe(
      '2534 MISSION ST San Francisco CA',
    );
  });

  it('matches whole words only, so a street name that contains a marker is not a unit', () => {
    const plain = '100 Mission Street San Francisco CA';
    expect(buildingAddress(addresses(plain, '100 Flora St'))).toBe('100 Flora St');
    expect(buildingAddress(addresses(plain, '100 Roomba St'))).toBe('100 Roomba St');
    expect(buildingAddress(addresses(plain, '100 Unity Pl'))).toBe('100 Unity Pl');
  });

  it('takes the shortest of all addresses when every one has a marker', () => {
    expect(buildingAddress(addresses('3150 18th St Ste 435', '3150 18th St #4', '3150 18th St Suite 10'))).toBe(
      '3150 18th St #4',
    );
  });

  it('picks the same address however the tenants are ordered', () => {
    const list = addresses('3150 18th St Ste 435', '3150 18th St', '3150 18th St San Francisco CA');
    expect(buildingAddress(list)).toBe('3150 18th St');
    expect(buildingAddress([...list].reverse())).toBe('3150 18th St');
  });
});

describe('tenantActivity', () => {
  const flags = (t: Tenant, year: number) => {
    const { active, isNew, isClosed } = tenantActivity(t, year);
    return { active, isNew, isClosed };
  };
  const quiet = { active: false, isNew: false, isClosed: false };

  it('open tenant: active from its start year on, New only in the start year', () => {
    const t = tenant({ status: 'open', start: 2018, end: null });
    expect(flags(t, 2017)).toEqual(quiet);
    expect(flags(t, 2018)).toEqual({ active: true, isNew: true, isClosed: false });
    expect(flags(t, 2019)).toEqual({ active: true, isNew: false, isClosed: false });
    expect(flags(t, 2026)).toEqual({ active: true, isNew: false, isClosed: false });
  });

  it('closed tenant: active through its end year, Closed only in the end year', () => {
    const t = tenant({ status: 'closed', start: 2015, end: 2019 });
    expect(flags(t, 2014)).toEqual(quiet);
    expect(flags(t, 2015)).toEqual({ active: true, isNew: true, isClosed: false });
    expect(flags(t, 2017)).toEqual({ active: true, isNew: false, isClosed: false });
    expect(flags(t, 2019)).toEqual({ active: true, isNew: false, isClosed: true });
    expect(flags(t, 2020)).toEqual(quiet);
  });

  it('is both New and Closed when it starts and ends in the same year', () => {
    const t = tenant({ status: 'closed', start: 2016, end: 2016 });
    expect(flags(t, 2016)).toEqual({ active: true, isNew: true, isClosed: true });
    expect(flags(t, 2015)).toEqual(quiet);
    expect(flags(t, 2017)).toEqual(quiet);
  });

  it('closed with an unknown start is active only in its end year, with Closed', () => {
    const t = tenant({ status: 'closed', start: null, end: 2019 });
    expect(flags(t, 2018)).toEqual(quiet);
    expect(flags(t, 2019)).toEqual({ active: true, isNew: false, isClosed: true });
    expect(flags(t, 2020)).toEqual(quiet);
  });

  it('open with an unknown start is never active', () => {
    const t = tenant({ status: 'open', start: null, end: null });
    for (const year of [2014, 2020, 2026]) expect(flags(t, year)).toEqual(quiet);
  });

  it('administratively closed (closed_unknown) is never active and never badged', () => {
    const withStart = tenant({ status: 'closed_unknown', start: 2018, end: null });
    for (const year of [2017, 2018, 2019, 2026]) expect(flags(withStart, year)).toEqual(quiet);
    const noStart = tenant({ status: 'closed_unknown', start: null, end: null });
    expect(flags(noStart, 2020)).toEqual(quiet);
  });

  it('an end year earlier than the start year is active only in those two years', () => {
    const t = tenant({ status: 'closed', start: 2018, end: 2016 });
    expect(flags(t, 2015)).toEqual(quiet);
    expect(flags(t, 2016)).toEqual({ active: true, isNew: false, isClosed: true });
    expect(flags(t, 2017)).toEqual(quiet);
    expect(flags(t, 2018)).toEqual({ active: true, isNew: true, isClosed: false });
    expect(flags(t, 2019)).toEqual(quiet);
    expect(flags(t, 2020)).toEqual(quiet);
  });
});

describe('splitTenantsByYear', () => {
  it('puts badged rows first, then the other active rows, each part in file order', () => {
    const tenants = [
      tenant({ name: 'Steady A', status: 'open', start: 2010 }),
      tenant({ name: 'Arrived B', status: 'open', start: 2020 }),
      tenant({ name: 'Steady C', status: 'open', start: 2012 }),
      tenant({ name: 'Left D', status: 'closed', start: 2011, end: 2020 }),
      tenant({ name: 'Steady E', status: 'closed', start: 2011, end: 2025 }),
    ];
    const { active, others } = splitTenantsByYear(tenants, 2020);
    expect(active.map((a) => a.tenant.name)).toEqual(['Arrived B', 'Left D', 'Steady A', 'Steady C', 'Steady E']);
    expect(active.map((a) => [a.isNew, a.isClosed])).toEqual([
      [true, false],
      [false, true],
      [false, false],
      [false, false],
      [false, false],
    ]);
    expect(others).toEqual([]);
  });

  it('keeps the tenants that are not active in file order as the other records', () => {
    const tenants = [
      tenant({ name: 'Future', status: 'open', start: 2024 }),
      tenant({ name: 'Here', status: 'open', start: 2010 }),
      tenant({ name: 'Admin', status: 'closed_unknown', start: 2011 }),
      tenant({ name: 'Gone', status: 'closed', start: 2012, end: 2015 }),
      tenant({ name: 'No start', status: 'open', start: null }),
    ];
    const { active, others } = splitTenantsByYear(tenants, 2020);
    expect(active.map((a) => a.tenant.name)).toEqual(['Here']);
    expect(others.map((t) => t.name)).toEqual(['Future', 'Admin', 'Gone', 'No start']);
  });

  it('loses no tenant: active plus others is the whole list', () => {
    const tenants = Array.from({ length: 40 }, (_, i) =>
      tenant({
        name: `T${i}`,
        status: i % 7 === 0 ? 'closed_unknown' : i % 3 === 0 ? 'closed' : 'open',
        start: i % 5 === 0 ? null : 2010 + (i % 12),
        end: i % 3 === 0 && i % 7 !== 0 ? 2012 + (i % 14) : null,
      }),
    );
    for (const year of [2014, 2019, 2020, 2026]) {
      const { active, others } = splitTenantsByYear(tenants, year);
      expect(active.length + others.length).toBe(tenants.length);
      expect(new Set([...active.map((a) => a.tenant), ...others]).size).toBe(tenants.length);
    }
  });

  it('is empty on both sides for no tenants', () => {
    expect(splitTenantsByYear([], 2020)).toEqual({ active: [], others: [] });
  });
});

// The map colors a building from the same two rules, so the badges must agree with the code.
describe('badges agree with the building year code on the map', () => {
  // The contract's rule, written out on its own: closed_unknown rows are ignored; arrival is
  // start === Y, departure is end === Y; code 0 none, 1 arrivals, 2 departures, 3 both.
  const contractCode = (tenants: readonly Tenant[], year: number): number => {
    const counted = tenants.filter((t) => t.status !== 'closed_unknown');
    return (counted.some((t) => t.start === year) ? 1 : 0) + (counted.some((t) => t.end === year) ? 2 : 0);
  };
  const badgeCode = (tenants: readonly Tenant[], year: number): number => {
    const { active } = splitTenantsByYear(tenants, year);
    return (active.some((a) => a.isNew) ? 1 : 0) + (active.some((a) => a.isClosed) ? 2 : 0);
  };

  const sets: Record<string, Tenant[]> = {
    'one open tenant': [tenant({ status: 'open', start: 2018 })],
    'open and closed in sequence': [
      tenant({ status: 'closed', start: 2014, end: 2017 }),
      tenant({ status: 'open', start: 2017 }),
    ],
    'same-year start and end': [tenant({ status: 'closed', start: 2020, end: 2020 })],
    'unknown dates and administrative closes': [
      tenant({ status: 'closed_unknown', start: 2019, end: null }),
      tenant({ status: 'open', start: null }),
      tenant({ status: 'closed', start: null, end: 2021 }),
    ],
    'end earlier than start': [tenant({ status: 'closed', start: 2018, end: 2016 })],
    'several tenants overlapping': [
      tenant({ status: 'open', start: 2012 }),
      tenant({ status: 'closed', start: 2015, end: 2022 }),
      tenant({ status: 'closed', start: 2019, end: 2020 }),
      tenant({ status: 'closed_unknown', start: 2016 }),
    ],
    none: [],
  };

  for (const [label, tenants] of Object.entries(sets)) {
    it(`${label}: the code from the tenants equals the code the badges show, every year`, () => {
      for (let year = 2010; year <= 2030; year += 1) {
        expect(badgeCode(tenants, year), `${label}, ${year}`).toBe(contractCode(tenants, year));
      }
    });
  }

  it('a colored building always has a badged row in the active list', () => {
    for (const tenants of Object.values(sets)) {
      for (let year = 2010; year <= 2030; year += 1) {
        const { active } = splitTenantsByYear(tenants, year);
        if (contractCode(tenants, year) > 0) expect(active.some((a) => a.isNew || a.isClosed)).toBe(true);
      }
    }
  });
});

describe('isSurvivor', () => {
  it('is true for an open tenant registered before the first year', () => {
    expect(isSurvivor(tenant({ status: 'open', start: 2013 }), 2014)).toBe(true);
    expect(isSurvivor(tenant({ status: 'open', start: 1981 }), 2014)).toBe(true);
  });

  it('is false from the first year on', () => {
    expect(isSurvivor(tenant({ status: 'open', start: 2014 }), 2014)).toBe(false);
    expect(isSurvivor(tenant({ status: 'open', start: 2020 }), 2014)).toBe(false);
  });

  it('is false once the tenant has closed', () => {
    expect(isSurvivor(tenant({ status: 'closed', start: 2010, end: 2018 }), 2014)).toBe(false);
  });

  it('is false for administratively closed rows, whose dates are unclear', () => {
    expect(isSurvivor(tenant({ status: 'closed_unknown', start: 2000 }), 2014)).toBe(false);
  });

  it('is false without a start year', () => {
    expect(isSurvivor(tenant({ status: 'open', start: null }), 2014)).toBe(false);
  });

  it('follows the first year it is given', () => {
    expect(isSurvivor(tenant({ status: 'open', start: 2015 }), 2016)).toBe(true);
  });
});

describe('tenantSpan', () => {
  const span = (overrides: Partial<Tenant>) => tenantSpan(tenant(overrides), 2014, 2026);

  it('runs from the start year to the last year for an open tenant', () => {
    expect(span({ status: 'open', start: 2018 })).toEqual({ from: 2018, to: 2026, clippedStart: false, openEnd: true });
  });

  it('runs from the start year to the end year for a closed tenant', () => {
    expect(span({ status: 'closed', start: 2016, end: 2019 })).toEqual({
      from: 2016,
      to: 2019,
      clippedStart: false,
      openEnd: false,
    });
  });

  it('starts at the first year, clipped, for a survivor registered earlier', () => {
    expect(span({ status: 'open', start: 1981 })).toEqual({ from: 2014, to: 2026, clippedStart: true, openEnd: true });
  });

  it('clips a closed tenant that started before the first year', () => {
    expect(span({ status: 'closed', start: 2010, end: 2018 })).toEqual({
      from: 2014,
      to: 2018,
      clippedStart: true,
      openEnd: false,
    });
  });

  it('is one year long when the tenant started and closed in the same year', () => {
    expect(span({ status: 'closed', start: 2018, end: 2018 })).toEqual({
      from: 2018,
      to: 2018,
      clippedStart: false,
      openEnd: false,
    });
  });

  it('clamps an end year past the last year', () => {
    expect(span({ status: 'closed', start: 2020, end: 2040 })?.to).toBe(2026);
  });

  it('is null for a tenant that closed before the first year', () => {
    expect(span({ status: 'closed', start: 2010, end: 2013 })).toBeNull();
  });

  it('is null for a tenant that starts after the last year', () => {
    expect(span({ status: 'open', start: 2030 })).toBeNull();
  });

  it('is null without a start year', () => {
    expect(span({ status: 'open', start: null })).toBeNull();
    expect(span({ status: 'closed', start: null, end: 2018 })).toBeNull();
  });

  it('is null for administratively closed rows', () => {
    expect(span({ status: 'closed_unknown', start: 2016 })).toBeNull();
  });

  it('is null when the end year is earlier than the start year (bad data)', () => {
    expect(span({ status: 'closed', start: 2019, end: 2016 })).toBeNull();
  });

  it('is null for a closed tenant with no end year', () => {
    expect(span({ status: 'closed', start: 2016, end: null })).toBeNull();
  });

  it('ignores an end year on an open tenant', () => {
    expect(span({ status: 'open', start: 2016, end: 2018 })).toEqual({
      from: 2016,
      to: 2026,
      clippedStart: false,
      openEnd: true,
    });
  });
});

describe('spanPercent', () => {
  const full = { from: 2014, to: 2026, clippedStart: false, openEnd: false };

  it('fills the whole strip for the whole range', () => {
    expect(spanPercent(full, 2014, 2026)).toEqual({ left: 0, width: 100 });
  });

  it('gives every year one equal cell', () => {
    expect(spanPercent({ ...full, from: 2018, to: 2020 }, 2014, 2026)).toEqual({ left: 30.77, width: 23.08 });
  });

  it('keeps the last year inside the strip', () => {
    expect(spanPercent({ ...full, from: 2026, to: 2026 }, 2014, 2026)).toEqual({ left: 92.31, width: 7.69 });
  });
});

describe('yearMarkPercent', () => {
  it('sits in the middle of the year cell', () => {
    expect(yearMarkPercent(2014, 2014, 2026)).toBe(3.85);
    expect(yearMarkPercent(2020, 2014, 2026)).toBe(50);
    expect(yearMarkPercent(2026, 2014, 2026)).toBe(96.15);
  });
});
