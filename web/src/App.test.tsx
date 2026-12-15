import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from './App';
import type { Meta, Tenant } from './data/types';
import { PLAYBACK_INTERVAL_MS } from './lib/playback';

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
      <button onClick={() => props.onSelect('b2')}>pick b2</button>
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
  building_count: 2,
  tenant_count: 4,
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

const otherTenants: Tenant[] = [
  {
    name: 'Corner Cafe',
    address: '1 OTHER ST San Francisco CA 94110',
    start: 2016,
    end: null,
    status: 'open',
    category: null,
    type: 'Food service',
    place: null,
  },
  {
    name: 'Next Door Gym',
    address: '',
    start: 2024,
    end: null,
    status: 'open',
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
    {
      type: 'Feature',
      properties: { id: 'b2', n: 2, y2020: 0 },
      geometry: { type: 'Polygon', coordinates: [[[2, 2], [3, 2], [3, 3], [2, 2]]] },
    },
  ],
};

const files: Record<string, unknown> = {
  'meta.json': meta,
  'buildings.geojson': buildings,
  'timelines.json': { b1: tenants, b2: otherTenants },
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
  vi.useRealTimers();
});

describe('App', () => {
  it('shows a loading state first', () => {
    stubData();
    render(<App />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
  });

  it('shows a Reload button on the error screen that reloads the page', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    stubData('timelines.json');
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Reload' }));
    expect(reload).toHaveBeenCalledTimes(1);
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
    expect(screen.getByTestId('map')).toHaveAttribute('data-features', '2');
    expect(container).toHaveTextContent('Registry as of 2026-12-14 · Overture release 2026-11-18.0');
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
  });

  it('invites a click until the first building has been selected, and not again after', async () => {
    stubData();
    render(<App />);
    const hint = await screen.findByTestId('map-hint');
    expect(hint).toHaveTextContent('Click a building to see who was registered there.');
    expect(hint).toHaveAttribute('role', 'note');
    fireEvent.click(screen.getByText('pick b1'));
    expect(screen.queryByTestId('map-hint')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('pick nothing'));
    expect(screen.queryByTestId('map-hint')).not.toBeInTheDocument();
  });

  it('keeps the loading message readable', () => {
    stubData();
    render(<App />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading map data…');
  });

  it('passes the slider year to the map', async () => {
    stubData();
    render(<App />);
    fireEvent.change(await screen.findByRole('slider', { name: 'Year' }), { target: { value: '2017' } });
    expect(screen.getByTestId('year-numeral')).toHaveTextContent('2017');
    expect(screen.getByTestId('map')).toHaveAttribute('data-year', '2017');
  });

  it('plays through the years, passing each one to the map, and stops on the last', async () => {
    stubData();
    render(<App />);
    await screen.findByRole('slider', { name: 'Year' });
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(PLAYBACK_INTERVAL_MS);
    });
    expect(screen.getByTestId('year-numeral')).toHaveTextContent('2021');
    expect(screen.getByTestId('map')).toHaveAttribute('data-year', '2021');
    act(() => {
      vi.advanceTimersByTime(PLAYBACK_INTERVAL_MS * 20);
    });
    expect(screen.getByTestId('year-numeral')).toHaveTextContent('2026');
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
  });

  it('pauses playback when the slider is dragged', async () => {
    stubData();
    render(<App />);
    const slider = await screen.findByRole('slider', { name: 'Year' });
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    act(() => {
      vi.advanceTimersByTime(PLAYBACK_INTERVAL_MS);
    });
    fireEvent.change(slider, { target: { value: '2017' } });
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(PLAYBACK_INTERVAL_MS * 3);
    });
    expect(screen.getByTestId('year-numeral')).toHaveTextContent('2017');
    expect(screen.getByTestId('map')).toHaveAttribute('data-year', '2017');
  });

  it('shows registrations and closures per year above the slider, and marks the selected year', async () => {
    stubData();
    render(<App />);
    const strip = await screen.findByRole('img', { name: 'Registrations and closures per year, 2014 to 2026' });
    const column = (year: number) => {
      const found = within(strip)
        .getAllByTestId('turnover-col')
        .find((element) => element.getAttribute('data-year') === String(year));
      if (!found) throw new Error(`no strip column for ${year}`);
      return found;
    };
    expect(column(2014)).toHaveAttribute('title', '2014: 1 registered, 0 closed');
    expect(column(2016)).toHaveAttribute('title', '2016: 1 registered, 0 closed');
    expect(column(2019)).toHaveAttribute('title', '2019: 0 registered, 1 closed');
    expect(column(2020)).toHaveAttribute('data-selected', 'true');
    fireEvent.change(screen.getByRole('slider', { name: 'Year' }), { target: { value: '2017' } });
    expect(column(2017)).toHaveAttribute('data-selected', 'true');
    expect(column(2020)).toHaveAttribute('data-selected', 'false');
  });

  describe('year slider value text', () => {
    // The strip is mouse-only and hidden from screen readers, so the range says the same thing out loud.
    const stripTitle = (year: number): string | null => {
      const found = screen
        .getAllByTestId('turnover-col')
        .find((element) => element.getAttribute('data-year') === String(year));
      if (!found) throw new Error(`no strip column for ${year}`);
      return found.getAttribute('title');
    };

    it('says the counts of the selected year, the same words as that year in the strip', async () => {
      stubData();
      render(<App />);
      const slider = await screen.findByRole('slider', { name: 'Year' });
      expect(stripTitle(2020)).toBe('2020: 0 registered, 0 closed');
      expect(slider).toHaveAttribute('aria-valuetext', stripTitle(2020));
    });

    it('follows the slider to another year', async () => {
      stubData();
      render(<App />);
      const slider = await screen.findByRole('slider', { name: 'Year' });
      fireEvent.change(slider, { target: { value: '2019' } });
      expect(stripTitle(2019)).toBe('2019: 0 registered, 1 closed');
      expect(slider).toHaveAttribute('aria-valuetext', stripTitle(2019));
      fireEvent.change(slider, { target: { value: '2016' } });
      expect(stripTitle(2016)).toBe('2016: 1 registered, 0 closed');
      expect(slider).toHaveAttribute('aria-valuetext', stripTitle(2016));
    });

    it('follows playback year by year', async () => {
      stubData();
      render(<App />);
      const slider = await screen.findByRole('slider', { name: 'Year' });
      vi.useFakeTimers();
      fireEvent.click(screen.getByRole('button', { name: 'Play' }));
      act(() => {
        vi.advanceTimersByTime(PLAYBACK_INTERVAL_MS);
      });
      expect(screen.getByTestId('year-numeral')).toHaveTextContent('2021');
      expect(slider).toHaveAttribute('aria-valuetext', stripTitle(2021));
      act(() => {
        vi.advanceTimersByTime(PLAYBACK_INTERVAL_MS * 3);
      });
      expect(screen.getByTestId('year-numeral')).toHaveTextContent('2024');
      expect(stripTitle(2024)).toBe('2024: 1 registered, 0 closed');
      expect(slider).toHaveAttribute('aria-valuetext', stripTitle(2024));
    });
  });

  it('shows the legend for the selected year and the area of the data', async () => {
    stubData();
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Changes in 2020' })).toBeInTheDocument();
    expect(screen.getByText('Data covers the Mission so far.')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('slider', { name: 'Year' }), { target: { value: '2017' } });
    expect(screen.getByRole('heading', { name: 'Changes in 2017' })).toBeInTheDocument();
  });

  it('folds an open phone legend away when a building is picked', async () => {
    vi.stubGlobal('innerWidth', 390);
    stubData();
    render(<App />);
    const legendButton = await screen.findByRole('button', { name: 'Legend' });
    fireEvent.click(legendButton);
    expect(screen.getByRole('heading', { name: 'Changes in 2020' })).toBeInTheDocument();
    fireEvent.click(screen.getByText('pick b1'));
    expect(screen.queryByRole('heading', { name: 'Changes in 2020' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Legend' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('shows the tenant type with the years in the panel', async () => {
    stubData();
    render(<App />);
    fireEvent.click(await screen.findByText('pick b1'));
    const panel = screen.getByRole('complementary', { name: 'Building details' });
    expect(panel).toHaveTextContent('Restaurant · registered since 1998');
    fireEvent.click(within(panel).getByRole('button', { name: 'Show 1 other record' }));
    expect(panel).toHaveTextContent('2014 to 2019');
    expect(panel).not.toHaveTextContent('· 2014 to 2019');
  });

  it('marks a business registered before the first year as here since, in the panel', async () => {
    stubData();
    render(<App />);
    fireEvent.click(await screen.findByText('pick b1'));
    const panel = screen.getByRole('complementary', { name: 'Building details' });
    expect(within(panel).getByTestId('badge-here-since')).toHaveTextContent('Here since 1998');
    expect(within(panel).getAllByTestId('years-track').length).toBeGreaterThan(0);
  });

  it('closes the panel on Escape', async () => {
    stubData();
    render(<App />);
    fireEvent.click(await screen.findByText('pick b1'));
    expect(screen.getByRole('complementary', { name: 'Building details' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    expect(screen.getByTestId('map')).toHaveAttribute('data-selected', '');
  });

  it('opens the panel for a selected building and closes it again', async () => {
    stubData();
    render(<App />);
    fireEvent.click(await screen.findByText('pick b1'));
    const panel = screen.getByRole('complementary', { name: 'Building details' });
    expect(panel).toHaveTextContent('2534 MISSION ST San Francisco CA 94110');
    expect(panel).toHaveTextContent('1 active in 2020 · 2 in all');
    expect(panel).toHaveTextContent('Foreign Cinema');
    expect(screen.getByTestId('map')).toHaveAttribute('data-selected', 'b1');

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    expect(screen.getByTestId('map')).toHaveAttribute('data-selected', '');
  });

  it('shows who was active in the slider year, with New and Closed badges, and follows the slider', async () => {
    stubData();
    render(<App />);
    fireEvent.click(await screen.findByText('pick b1'));
    const panel = screen.getByRole('complementary', { name: 'Building details' });
    expect(panel).toHaveTextContent('1 active in 2020 · 2 in all');
    expect(within(panel).queryByText('Old Shop')).not.toBeInTheDocument();
    expect(within(panel).queryByTestId('badge-closed')).not.toBeInTheDocument();

    const slider = screen.getByRole('slider', { name: 'Year' });
    fireEvent.change(slider, { target: { value: '2019' } });
    expect(panel).toHaveTextContent('2 active in 2019 · 2 in all');
    const names = within(panel).getAllByTestId('tenant-name').map((name) => name.textContent);
    expect(names).toEqual(['Old Shop', 'Foreign Cinema']);
    expect(within(panel).getByTestId('badge-closed')).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: /other record/ })).not.toBeInTheDocument();

    fireEvent.change(slider, { target: { value: '2014' } });
    expect(within(panel).getByTestId('badge-new')).toBeInTheDocument();
    expect(panel).toHaveTextContent('2 active in 2014 · 2 in all');
  });

  it('says so when nobody was registered in the slider year, and still lists everyone under other records', async () => {
    stubData();
    render(<App />);
    fireEvent.click(await screen.findByText('pick b2'));
    const panel = screen.getByRole('complementary', { name: 'Building details' });
    fireEvent.change(screen.getByRole('slider', { name: 'Year' }), { target: { value: '2014' } });
    expect(panel).toHaveTextContent('Nothing registered here in 2014.');
    expect(panel).toHaveTextContent('0 active in 2014 · 2 in all');
    fireEvent.click(within(panel).getByRole('button', { name: 'Show 2 other records' }));
    expect(within(panel).getAllByTestId('tenant-name').map((name) => name.textContent)).toEqual([
      'Corner Cafe',
      'Next Door Gym',
    ]);
  });

  it('collapses the other records when the year changes', async () => {
    stubData();
    render(<App />);
    fireEvent.click(await screen.findByText('pick b1'));
    const panel = screen.getByRole('complementary', { name: 'Building details' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Show 1 other record' }));
    expect(within(panel).getByRole('button', { name: 'Hide other records' })).toHaveAttribute('aria-expanded', 'true');
    expect(within(panel).getByText('Old Shop')).toBeInTheDocument();

    fireEvent.change(screen.getByRole('slider', { name: 'Year' }), { target: { value: '2021' } });
    expect(within(panel).getByRole('button', { name: 'Show 1 other record' })).toHaveAttribute('aria-expanded', 'false');
    expect(within(panel).queryByText('Old Shop')).not.toBeInTheDocument();
  });

  it('collapses the other records when another building is selected', async () => {
    stubData();
    render(<App />);
    fireEvent.click(await screen.findByText('pick b1'));
    fireEvent.click(screen.getByRole('button', { name: 'Show 1 other record' }));
    expect(screen.getByText('Old Shop')).toBeInTheDocument();

    fireEvent.click(screen.getByText('pick b2'));
    const panel = screen.getByRole('complementary', { name: 'Building details' });
    expect(panel).toHaveTextContent('1 OTHER ST San Francisco CA 94110');
    expect(panel).toHaveTextContent('1 active in 2020 · 2 in all');
    expect(within(panel).getByRole('button', { name: 'Show 1 other record' })).toHaveAttribute('aria-expanded', 'false');
    expect(within(panel).queryByText('Next Door Gym')).not.toBeInTheDocument();
  });

  it('closes the panel when the map reports a click on empty ground', async () => {
    stubData();
    render(<App />);
    fireEvent.click(await screen.findByText('pick b1'));
    fireEvent.click(screen.getByText('pick nothing'));
    await waitFor(() => expect(screen.queryByRole('complementary')).not.toBeInTheDocument());
  });
});
