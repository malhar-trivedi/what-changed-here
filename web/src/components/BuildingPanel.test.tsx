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

  it('shows the years text and the category when present', () => {
    const tenants = [
      tenant({ name: 'Foreign Cinema', start: 1998, status: 'open', category: 'restaurant' }),
      tenant({ name: 'Old Shop', start: 2014, end: 2019, status: 'closed' }),
    ];
    render(<BuildingPanel tenants={tenants} onClose={() => {}} />);
    const [first, second] = rows();
    expect(first).toHaveTextContent('Foreign Cinema');
    expect(first).toHaveTextContent('registered since 1998');
    expect(first).toHaveTextContent('restaurant');
    expect(second).toHaveTextContent('Old Shop');
    expect(second).toHaveTextContent('2014 to 2019');
    expect(within(second as HTMLElement).queryByTestId('tenant-category')).not.toBeInTheDocument();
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
