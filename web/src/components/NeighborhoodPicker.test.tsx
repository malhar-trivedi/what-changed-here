import { fireEvent, render, screen } from '@testing-library/react';
import type { Neighborhood, NeighborhoodYear } from '../data/types';
import { NeighborhoodPicker } from './NeighborhoodPicker';

const years = (counts: Record<number, [number, number, number, number]>): NeighborhoodYear[] =>
  [2018, 2019, 2020].map((year) => {
    const [arrivals, departures, storefront_arrivals, storefront_departures] = counts[year] ?? [0, 0, 0, 0];
    return { year, arrivals, departures, storefront_arrivals, storefront_departures };
  });

const neighborhood = (slug: string, name: string, counts: Record<number, [number, number, number, number]>): Neighborhood => ({
  slug,
  name,
  bbox: [-122.43, 37.74, -122.39, 37.79],
  buildings: 10,
  tenants: 20,
  years: years(counts),
});

// Sorted by name, as neighborhoods.json is. Mission and South of Market overlap in 2020, so a city total sums them.
const neighborhoods: Neighborhood[] = [
  neighborhood('financial-district-south-beach', 'Financial District/South Beach', { 2020: [7, 3, 5, 2] }),
  neighborhood('mission', 'Mission', { 2019: [12, 4, 9, 3], 2020: [1234, 56, 1000, 40] }),
  neighborhood('soma', 'South of Market', { 2020: [20, 30, 10, 15] }),
];

type Props = React.ComponentProps<typeof NeighborhoodPicker>;
type Overrides = Partial<Props>;

function setup(overrides: Overrides = {}) {
  const onChange = vi.fn();
  let props: Props = { neighborhoods, scope: null, year: 2020, storefrontOnly: false, onChange, ...overrides };
  const view = render(<NeighborhoodPicker {...props} />);
  return {
    onChange,
    select: screen.getByRole('combobox', { name: 'Neighborhood' }),
    /** Renders again with these props changed and the others as they were. */
    update: (next: Overrides) => {
      props = { ...props, ...next };
      view.rerender(<NeighborhoodPicker {...props} />);
    },
  };
}

describe('NeighborhoodPicker', () => {
  describe('the select', () => {
    it('is a native select labelled Neighborhood', () => {
      const { select } = setup();
      expect(select.tagName).toBe('SELECT');
    });

    it('lists All of San Francisco first, with an empty value, then the neighborhoods by name', () => {
      const { select } = setup();
      const options = Array.from(select.querySelectorAll('option'));
      expect(options.map((option) => option.textContent)).toEqual([
        'All of San Francisco',
        'Financial District/South Beach',
        'Mission',
        'South of Market',
      ]);
      expect(options.map((option) => option.value)).toEqual(['', 'financial-district-south-beach', 'mission', 'soma']);
    });

    it('shows the scope it is given, and All of San Francisco for none', () => {
      const { select, update } = setup();
      expect(select).toHaveValue('');
      update({ scope: 'soma' });
      expect(select).toHaveValue('soma');
      expect(screen.getByRole('option', { name: 'South of Market', selected: true })).toBeInTheDocument();
    });

    it('reports the slug of the chosen neighborhood, and null for All of San Francisco', () => {
      const { select, onChange, update } = setup();
      fireEvent.change(select, { target: { value: 'mission' } });
      expect(onChange).toHaveBeenLastCalledWith('mission');
      update({ scope: 'mission' });
      fireEvent.change(select, { target: { value: '' } });
      expect(onChange).toHaveBeenLastCalledWith(null);
      expect(onChange).toHaveBeenCalledTimes(2);
    });

    it('changes nothing by itself: the scope is the parent’s to set', () => {
      const { select } = setup();
      fireEvent.change(select, { target: { value: 'mission' } });
      expect(select).toHaveValue('');
    });
  });

  describe('the summary line', () => {
    it('says the whole city’s registrations and closures in the year, with no thousands separator', () => {
      setup({ year: 2020 });
      // 7 + 1234 + 20 registered and 3 + 56 + 30 closed.
      expect(screen.getByText('All of San Francisco, 2020: 1261 registered, 89 closed')).toBeInTheDocument();
    });

    it('says the chosen neighborhood’s numbers under its name', () => {
      setup({ scope: 'mission', year: 2020 });
      expect(screen.getByText('Mission, 2020: 1234 registered, 56 closed')).toBeInTheDocument();
    });

    it('uses the name as written, slashes and all', () => {
      setup({ scope: 'financial-district-south-beach', year: 2020 });
      expect(screen.getByText('Financial District/South Beach, 2020: 7 registered, 3 closed')).toBeInTheDocument();
    });

    it('follows the year', () => {
      const { update } = setup({ scope: 'mission', year: 2020 });
      update({ year: 2019 });
      expect(screen.getByText('Mission, 2019: 12 registered, 4 closed')).toBeInTheDocument();
      update({ year: 2018 });
      expect(screen.getByText('Mission, 2018: 0 registered, 0 closed')).toBeInTheDocument();
    });

    it('sums the storefront counts while the storefront switch is on, as the strip does', () => {
      const { update } = setup({ scope: 'mission', year: 2020, storefrontOnly: true });
      expect(screen.getByText('Mission, 2020: 1000 registered, 40 closed')).toBeInTheDocument();
      update({ scope: null });
      // 5 + 1000 + 10 registered and 2 + 40 + 15 closed.
      expect(screen.getByText('All of San Francisco, 2020: 1015 registered, 57 closed')).toBeInTheDocument();
      update({ storefrontOnly: false });
      expect(screen.getByText('All of San Francisco, 2020: 1261 registered, 89 closed')).toBeInTheDocument();
    });

    it('says zero for a year the data does not have', () => {
      setup({ scope: 'mission', year: 2030 });
      expect(screen.getByText('Mission, 2030: 0 registered, 0 closed')).toBeInTheDocument();
    });

    it('is one line of text, below the select, and describes it', () => {
      const { select } = setup({ scope: 'mission' });
      const summary = screen.getByText('Mission, 2020: 1234 registered, 56 closed');
      expect(select.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(select).toHaveAccessibleDescription('Mission, 2020: 1234 registered, 56 closed');
    });
  });
});
