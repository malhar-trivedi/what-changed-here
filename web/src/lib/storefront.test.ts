import type { Tenant } from '../data/types';
import { hiddenCount, isStorefront, placeWarning, visibleTenants, yearCodeProperty } from './storefront';

const tenant = (overrides: Partial<Tenant> = {}): Tenant => ({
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

describe('isStorefront', () => {
  it('is true when the field says so', () => {
    expect(isStorefront(tenant({ storefront: true }))).toBe(true);
  });

  it('is false when the field says so', () => {
    expect(isStorefront(tenant({ storefront: false }))).toBe(false);
  });

  it('is true when the field is missing, so a bundle from before the field existed shows everything', () => {
    expect(isStorefront(tenant())).toBe(true);
  });
});

describe('visibleTenants', () => {
  const landlord = tenant({ name: 'Landlord', storefront: false });
  const cafe = tenant({ name: 'Cafe', storefront: true });
  const legacy = tenant({ name: 'Legacy' });
  const unit = tenant({ name: 'Unit 4', storefront: false });
  const all = [landlord, cafe, legacy, unit];

  it('returns every tenant when the filter is off', () => {
    expect(visibleTenants(all, false)).toEqual(all);
  });

  it('returns only the storefronts when the filter is on, keeping the order', () => {
    expect(visibleTenants(all, true)).toEqual([cafe, legacy]);
  });

  it('returns nothing for a building of non-storefronts only', () => {
    expect(visibleTenants([landlord, unit], true)).toEqual([]);
  });
});

describe('hiddenCount', () => {
  it('counts the tenants that are not storefronts', () => {
    expect(
      hiddenCount([
        tenant({ storefront: false }),
        tenant({ storefront: true }),
        tenant(),
        tenant({ storefront: false }),
      ]),
    ).toBe(2);
  });

  it('is 0 when everyone is a storefront, or there is nobody', () => {
    expect(hiddenCount([tenant(), tenant({ storefront: true })])).toBe(0);
    expect(hiddenCount([])).toBe(0);
  });
});

describe('yearCodeProperty', () => {
  it('names the storefront code property when only storefronts are shown', () => {
    expect(yearCodeProperty(2020, true)).toBe('s2020');
  });

  it('names the all-registrations code property otherwise', () => {
    expect(yearCodeProperty(2020, false)).toBe('y2020');
    expect(yearCodeProperty(2014, false)).toBe('y2014');
  });
});

describe('placeWarning', () => {
  it('is true for an open registration whose Overture place is permanently closed', () => {
    expect(placeWarning(tenant({ status: 'open', place_status: 'permanently_closed' }))).toBe(true);
  });

  it('is false when the place is open, has no status, or the field is missing', () => {
    expect(placeWarning(tenant({ status: 'open', place_status: 'open' }))).toBe(false);
    expect(placeWarning(tenant({ status: 'open', place_status: null }))).toBe(false);
    expect(placeWarning(tenant({ status: 'open' }))).toBe(false);
  });

  it('is false for a registration that is already closed, whatever the place says', () => {
    expect(placeWarning(tenant({ status: 'closed', end: 2019, place_status: 'permanently_closed' }))).toBe(false);
    expect(placeWarning(tenant({ status: 'closed_unknown', place_status: 'permanently_closed' }))).toBe(false);
  });
});
