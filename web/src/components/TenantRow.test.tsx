import { render, screen, within } from '@testing-library/react';
import type { Tenant } from '../data/types';
import { TenantRow } from './TenantRow';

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

const renderRow = (t: Tenant, props: { isNew?: boolean; isClosed?: boolean; muted?: boolean; year?: number } = {}) =>
  render(
    <ul>
      <TenantRow tenant={t} year={2020} firstYear={2014} lastYear={2026} {...props} />
    </ul>,
  );

describe('TenantRow here since badge', () => {
  it('shows for an open tenant registered before the first year', () => {
    renderRow(tenant({ start: 1981 }));
    expect(screen.getByTestId('badge-here-since')).toHaveTextContent('Here since 1981');
  });

  it('sits on the name line, after the name', () => {
    renderRow(tenant({ name: 'Foreign Cinema', start: 1998 }));
    const title = screen.getByTestId('tenant-name').parentElement as HTMLElement;
    expect(within(title).getByTestId('badge-here-since')).toBeInTheDocument();
    expect(title.firstElementChild).toBe(screen.getByTestId('tenant-name'));
  });

  it('is absent for a tenant registered in the first year or later', () => {
    renderRow(tenant({ start: 2014 }));
    expect(screen.queryByTestId('badge-here-since')).not.toBeInTheDocument();
  });

  it('is absent once the tenant has closed', () => {
    renderRow(tenant({ status: 'closed', start: 2005, end: 2016 }), { year: 2016, isClosed: true });
    expect(screen.queryByTestId('badge-here-since')).not.toBeInTheDocument();
  });

  it('is absent for administratively closed rows', () => {
    renderRow(tenant({ status: 'closed_unknown', start: 2005 }));
    expect(screen.queryByTestId('badge-here-since')).not.toBeInTheDocument();
  });

  it('is absent on a muted row, which is not active in the year', () => {
    renderRow(tenant({ start: 1981 }), { muted: true });
    expect(screen.queryByTestId('badge-here-since')).not.toBeInTheDocument();
  });

  it('keeps the name and the years line exactly as before', () => {
    renderRow(tenant({ name: 'Foreign Cinema', start: 1998, type: 'Restaurant' }));
    expect(screen.getByTestId('tenant-name')).toHaveTextContent('Foreign Cinema');
    expect(screen.getByTestId('tenant-detail')).toHaveTextContent('Restaurant · registered since 1998');
  });
});

describe('TenantRow years track', () => {
  it('draws a bar over the years the tenant was registered, and a mark at the selected year', () => {
    renderRow(tenant({ status: 'closed', start: 2018, end: 2020 }), { year: 2020 });
    expect(screen.getByTestId('years-bar')).toHaveStyle({ left: '30.77%', width: '23.08%' });
    expect(screen.getByTestId('years-mark')).toHaveStyle({ left: '50%' });
  });

  it('is hidden from assistive technology, since the text line carries the same facts', () => {
    renderRow(tenant({ start: 2018 }));
    expect(screen.getByTestId('years-track')).toHaveAttribute('aria-hidden', 'true');
  });

  it('marks a bar that starts before the first year, and one that is still open', () => {
    renderRow(tenant({ start: 1981 }));
    expect(screen.getByTestId('years-bar')).toHaveClass('years-bar-clipped', 'years-bar-open');
  });

  it('marks neither for a closed tenant that started within the range', () => {
    renderRow(tenant({ status: 'closed', start: 2016, end: 2019 }));
    expect(screen.getByTestId('years-bar')).not.toHaveClass('years-bar-clipped');
    expect(screen.getByTestId('years-bar')).not.toHaveClass('years-bar-open');
  });

  it.each([
    ['administratively closed', tenant({ status: 'closed_unknown', start: 2016 })],
    ['without a start year', tenant({ start: null })],
    ['with an end before its start', tenant({ status: 'closed', start: 2019, end: 2016 })],
  ])('is not drawn for a tenant %s', (_label, t) => {
    renderRow(t);
    expect(screen.queryByTestId('years-track')).not.toBeInTheDocument();
  });

  it('is also drawn on muted rows', () => {
    renderRow(tenant({ start: 2024 }), { muted: true });
    expect(screen.getByTestId('years-track')).toBeInTheDocument();
  });
});

describe('TenantRow place status note', () => {
  const note = 'Overture lists this place as permanently closed.';

  it('says so under the detail line when the registry has the business open but Overture lists the place as permanently closed', () => {
    renderRow(tenant({ start: 2015, place: 'p1', place_status: 'permanently_closed' }));
    expect(screen.getByTestId('tenant-note')).toHaveTextContent(new RegExp(`^${note}$`));
    const detail = screen.getByTestId('tenant-detail');
    expect(detail.compareDocumentPosition(screen.getByTestId('tenant-note')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('is also shown on a muted row', () => {
    renderRow(tenant({ start: 2024, place: 'p1', place_status: 'permanently_closed' }), { muted: true });
    expect(screen.getByText(note)).toBeInTheDocument();
  });

  it.each([
    ['closed', tenant({ status: 'closed', start: 2015, end: 2018 })],
    ['administratively closed', tenant({ status: 'closed_unknown', start: 2015 })],
  ])('is absent for a tenant that is %s, however the place is listed', (_label, closed) => {
    renderRow({ ...closed, place: 'p1', place_status: 'permanently_closed' });
    expect(screen.queryByText(note)).not.toBeInTheDocument();
  });

  it.each([
    ['an open place', { place: 'p1', place_status: 'open' as const }],
    ['a place with no status', { place: 'p1', place_status: null }],
    ['no place status at all', {}],
  ])('is absent when the tenant has %s', (_label, overrides) => {
    renderRow(tenant({ start: 2015, ...overrides }));
    expect(screen.queryByTestId('tenant-note')).not.toBeInTheDocument();
  });
});
