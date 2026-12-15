import { buildingAddress, tenantDetailLine, tenantYearsText } from './tenants';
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
  it('is the first tenant address that is not empty', () => {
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
});
