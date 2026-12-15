import { fireEvent, render, screen, within } from '@testing-library/react';
import { BuildingPanel } from './BuildingPanel';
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

const rows = () => screen.getAllByRole('listitem');

describe('BuildingPanel', () => {
  it('shows the address of the first tenant that has one', () => {
    const tenants = [
      tenant({ name: 'A', address: '' }),
      tenant({ name: 'B', address: '2534 MISSION ST San Francisco CA 94110' }),
    ];
    render(<BuildingPanel tenants={tenants} onClose={() => {}} />);
    expect(screen.getByRole('heading', { name: '2534 MISSION ST San Francisco CA 94110' })).toBeInTheDocument();
  });

  it('omits the address when no tenant has one', () => {
    render(<BuildingPanel tenants={[tenant({ address: '' })]} onClose={() => {}} />);
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  it('shows the number of tenants', () => {
    const tenants = [tenant({ name: 'A' }), tenant({ name: 'B' }), tenant({ name: 'C' })];
    render(<BuildingPanel tenants={tenants} onClose={() => {}} />);
    expect(screen.getByText('3 tenants')).toBeInTheDocument();
  });

  it('uses the singular for one tenant', () => {
    render(<BuildingPanel tenants={[tenant({ name: 'A' })]} onClose={() => {}} />);
    expect(screen.getByText('1 tenant')).toBeInTheDocument();
  });

  it('lists the tenants in the order given', () => {
    const tenants = [tenant({ name: 'Zeta' }), tenant({ name: 'Alpha' }), tenant({ name: 'Mid' })];
    render(<BuildingPanel tenants={tenants} onClose={() => {}} />);
    const names = rows().map((row) => within(row).getByTestId('tenant-name').textContent);
    expect(names).toEqual(['Zeta', 'Alpha', 'Mid']);
  });

  it('shows the name, then one muted line with the type and the years', () => {
    const tenants = [
      tenant({ name: 'Foreign Cinema', start: 1998, status: 'open', type: 'Restaurant' }),
      tenant({ name: 'Old Shop', start: 2014, end: 2019, status: 'closed', type: 'Retail trade' }),
    ];
    render(<BuildingPanel tenants={tenants} onClose={() => {}} />);
    const [first, second] = rows() as [HTMLElement, HTMLElement];
    expect(within(first).getByTestId('tenant-name')).toHaveTextContent(/^Foreign Cinema$/);
    expect(within(first).getByTestId('tenant-detail')).toHaveTextContent(/^Restaurant · registered since 1998$/);
    expect(within(second).getByTestId('tenant-name')).toHaveTextContent(/^Old Shop$/);
    expect(within(second).getByTestId('tenant-detail')).toHaveTextContent(/^Retail trade · 2014 to 2019$/);
  });

  it('puts the name above the detail line', () => {
    render(<BuildingPanel tenants={[tenant({ name: 'A', type: 'Cafe', start: 2015 })]} onClose={() => {}} />);
    const row = rows()[0] as HTMLElement;
    const name = within(row).getByTestId('tenant-name');
    const detail = within(row).getByTestId('tenant-detail');
    expect(name.compareDocumentPosition(detail) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows just the years when the type is null', () => {
    const tenants = [tenant({ name: 'Anon', start: null, status: 'open', type: null })];
    render(<BuildingPanel tenants={tenants} onClose={() => {}} />);
    expect(within(rows()[0] as HTMLElement).getByTestId('tenant-detail')).toHaveTextContent(
      /^registered, year unknown$/,
    );
  });

  it('shows the type, not the raw category', () => {
    const tenants = [tenant({ name: 'Foreign Cinema', start: 1998, category: 'restaurant', type: 'Dining' })];
    render(<BuildingPanel tenants={tenants} onClose={() => {}} />);
    const row = rows()[0] as HTMLElement;
    expect(row).toHaveTextContent('Dining · registered since 1998');
    expect(row).not.toHaveTextContent('restaurant');
    expect(within(row).queryByTestId('tenant-category')).not.toBeInTheDocument();
  });

  it('renders every tenant of a large building', () => {
    const tenants = Array.from({ length: 559 }, (_, i) => tenant({ name: `Tenant ${i}` }));
    render(<BuildingPanel tenants={tenants} onClose={() => {}} />);
    expect(rows()).toHaveLength(559);
    expect(screen.getByText('559 tenants')).toBeInTheDocument();
  });

  it('calls onClose from the close button', () => {
    const onClose = vi.fn();
    render(<BuildingPanel tenants={[tenant({})]} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
