import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from './App';
import type { Meta, Tenant } from './data/types';

vi.mock('./components/MapView', () => ({
  MapView: (props: {
    year: number;
    selectedId: string | null;
    buildings: { features: unknown[] };
    onSelect: (id: string | null) => void;
  }) => (
    <div
      data-testid="map"
      data-year={props.year}
      data-selected={props.selectedId ?? ''}
      data-features={props.buildings.features.length}
    >
      <button onClick={() => props.onSelect('b1')}>pick b1</button>
      <button onClick={() => props.onSelect(null)}>pick nothing</button>
    </div>
  ),
}));

const meta: Meta = {
  area: 'mission',
  registry_as_of: '2026-12-14',
  overture_release: '2026-11-18.0',
  first_year: 2014,
  last_year: 2026,
  building_count: 1,
  tenant_count: 2,
};

const tenants: Tenant[] = [
  {
    name: 'Foreign Cinema',
    address: '2534 MISSION ST San Francisco CA 94110',
    start: 1998,
    end: null,
    status: 'open',
    category: 'restaurant',
    type: 'Restaurant',
    place: null,
  },
  {
    name: 'Old Shop',
    address: '',
    start: 2014,
    end: 2019,
    status: 'closed',
    category: null,
    type: null,
    place: null,
  },
];

const buildings = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { id: 'b1', n: 2, y2020: 0 },
      geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
    },
  ],
};

const files: Record<string, unknown> = {
  'meta.json': meta,
  'buildings.geojson': buildings,
  'timelines.json': { b1: tenants },
};

function stubData(failing?: string) {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      const file = url.split('/').pop() ?? '';
      if (file === failing) return Promise.resolve(new Response('', { status: 404 }));
      return Promise.resolve(new Response(JSON.stringify(files[file])));
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('App', () => {
  it('shows a loading state first', () => {
    stubData();
    render(<App />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
  });

  it('shows a readable error naming the file that failed', async () => {
    stubData('timelines.json');
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent('timelines.json');
  });

  it('shows the map, the slider at 2020 and the footer once loaded', async () => {
    stubData();
    const { container } = render(<App />);
    const slider = await screen.findByRole('slider', { name: 'Year' });
    expect(slider).toHaveValue('2020');
    expect(slider).toHaveAttribute('min', '2014');
    expect(slider).toHaveAttribute('max', '2026');
    expect(screen.getByTestId('map')).toHaveAttribute('data-year', '2020');
    expect(screen.getByTestId('map')).toHaveAttribute('data-features', '1');
    expect(container).toHaveTextContent('Registry as of 2026-12-14 · Overture release 2026-11-18.0');
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
  });

  it('passes the slider year to the map', async () => {
    stubData();
    render(<App />);
    fireEvent.change(await screen.findByRole('slider', { name: 'Year' }), { target: { value: '2017' } });
    expect(screen.getByTestId('year-numeral')).toHaveTextContent('2017');
    expect(screen.getByTestId('map')).toHaveAttribute('data-year', '2017');
  });

  it('shows the legend for the selected year and the area of the data', async () => {
    stubData();
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Changes in 2020' })).toBeInTheDocument();
    expect(screen.getByText('Data covers the Mission so far.')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('slider', { name: 'Year' }), { target: { value: '2017' } });
    expect(screen.getByRole('heading', { name: 'Changes in 2017' })).toBeInTheDocument();
  });

  it('shows the tenant type with the years in the panel', async () => {
    stubData();
    render(<App />);
    fireEvent.click(await screen.findByText('pick b1'));
    const panel = screen.getByRole('complementary', { name: 'Building details' });
    expect(panel).toHaveTextContent('Restaurant · registered since 1998');
    expect(panel).toHaveTextContent('2014 to 2019');
    expect(panel).not.toHaveTextContent('· 2014 to 2019');
  });

  it('opens the panel for a selected building and closes it again', async () => {
    stubData();
    render(<App />);
    fireEvent.click(await screen.findByText('pick b1'));
    const panel = screen.getByRole('complementary', { name: 'Building details' });
    expect(panel).toHaveTextContent('2534 MISSION ST San Francisco CA 94110');
    expect(panel).toHaveTextContent('2 tenants');
    expect(panel).toHaveTextContent('Foreign Cinema');
    expect(screen.getByTestId('map')).toHaveAttribute('data-selected', 'b1');

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    expect(screen.getByTestId('map')).toHaveAttribute('data-selected', '');
  });

  it('closes the panel when the map reports a click on empty ground', async () => {
    stubData();
    render(<App />);
    fireEvent.click(await screen.findByText('pick b1'));
    fireEvent.click(screen.getByText('pick nothing'));
    await waitFor(() => expect(screen.queryByRole('complementary')).not.toBeInTheDocument());
  });
});
