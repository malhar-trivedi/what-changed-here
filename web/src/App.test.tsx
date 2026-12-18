import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from './App';
import { clearTimelinesCache } from './data/useTimelines';
import type { Bbox, Meta, Neighborhood, NeighborhoodYear, Selection, Tenant } from './data/types';
import type { PlaceRow, PlaceSelection } from './lib/places';
import type { SearchRow } from './lib/search';
import { PLAYBACK_INTERVAL_MS } from './lib/playback';

// The map is tested on its own; here it is a stand-in that shows what App passes and picks buildings on request.
// b1 is in the Mission and b2 in South of Market, so picking both goes through two neighborhoods.
const pickable: Record<string, Selection> = {
  b1: { id: 'b1', nb: 'mission', cx: -122.4148, cy: 37.7599 },
  b2: { id: 'b2', nb: 'soma', cx: -122.4, cy: 37.78 },
};

vi.mock('./components/MapView', () => ({
  MapView: (props: {
    meta: Meta;
    year: number;
    storefrontOnly: boolean;
    selection: Selection | null;
    onSelect: (selection: Selection | null) => void;
    focusBounds?: { bbox: Bbox; nonce: number } | null;
    places?: { rows: unknown[] | null; group: number | null; visible: boolean };
    selectedPlace?: PlaceSelection | null;
    onSelectPlace?: (place: PlaceSelection | null) => void;
  }) => (
    <div
      data-testid="map"
      data-year={props.year}
      data-storefront-only={String(props.storefrontOnly)}
      data-selected={props.selection?.id ?? ''}
      data-selected-nb={props.selection?.nb ?? ''}
      data-tiles={props.meta.tiles.file}
      data-bbox={props.meta.bbox.join(',')}
      data-focus-bbox={props.focusBounds?.bbox.join(',') ?? ''}
      data-focus-nonce={props.focusBounds?.nonce ?? ''}
      data-place-rows={props.places?.rows?.length ?? ''}
      data-place-group={String(props.places?.group ?? '')}
      data-places-visible={String(props.places?.visible)}
      data-selected-place={props.selectedPlace?.i ?? ''}
      data-selected-place-cx={props.selectedPlace?.cx ?? ''}
      data-selected-place-cy={props.selectedPlace?.cy ?? ''}
    >
      <button onClick={() => props.onSelect(pickable.b1!)}>pick b1</button>
      <button onClick={() => props.onSelect(pickable.b2!)}>pick b2</button>
      <button onClick={() => props.onSelect(null)}>pick nothing</button>
      <button onClick={() => props.onSelectPlace?.({ i: 1, cx: -122.4141, cy: 37.7623 })}>pick place 1</button>
      <button onClick={() => props.onSelectPlace?.({ i: 0, cx: -122.4192, cy: 37.7568 })}>pick place 0</button>
      <button onClick={() => props.onSelectPlace?.(null)}>clear place</button>
      {/* A click on the dot of any row: what the real map reports for it, the row index and its point. */}
      {(props.places?.rows ?? []).map((row, i) => (
        <button key={i} onClick={() => props.onSelectPlace?.({ i, cx: (row as PlaceRow)[0], cy: (row as PlaceRow)[1] })}>
          {`pick row ${i}`}
        </button>
      ))}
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
  bbox: [-122.43, 37.74, -122.39, 37.79],
  tiles: { file: 'buildings.pmtiles', layer: 'buildings', minzoom: 11, maxzoom: 16 },
  neighborhood_count: 2,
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

/** One row for every year of the data, zero unless `counts` has the year: [arrivals, departures, storefront arrivals, storefront departures]. */
const yearRows = (counts: Record<number, [number, number, number?, number?]>): NeighborhoodYear[] =>
  Array.from({ length: 13 }, (_, index) => {
    const year = 2014 + index;
    const [arrivals, departures, storefrontArrivals = arrivals, storefrontDepartures = departures] = counts[year] ?? [0, 0];
    return {
      year,
      arrivals,
      departures,
      storefront_arrivals: storefrontArrivals,
      storefront_departures: storefrontDepartures,
    };
  });

const MISSION_BBOX: Bbox = [-122.43, 37.74, -122.4, 37.77];
const SOMA_BBOX: Bbox = [-122.41, 37.77, -122.39, 37.79];

const neighborhood = (
  slug: string,
  name: string,
  counts: Record<number, [number, number, number?, number?]>,
  bbox: Bbox = [-122.43, 37.74, -122.39, 37.79],
): Neighborhood => ({
  slug,
  name,
  bbox,
  buildings: 1,
  tenants: 2,
  years: yearRows(counts),
});

// The Mission has Foreign Cinema (here since before the data) and Old Shop (2014 to 2019); South of Market has
// Corner Cafe (2016) and Next Door Gym (2024).
const neighborhoods: Neighborhood[] = [
  neighborhood('mission', 'Mission', { 2014: [1, 0], 2019: [0, 1] }, MISSION_BBOX),
  neighborhood('soma', 'South of Market', { 2016: [1, 0], 2024: [1, 0] }, SOMA_BBOX),
];

// One row per building with an address, sorted by label.
const searchRows: SearchRow[] = [
  ['1 OTHER ST San Francisco CA 94110', 'b2', 'soma', -122.4, 37.78],
  ['2534 MISSION ST San Francisco CA 94110', 'b1', 'mission', -122.4148, 37.7599],
];

const placesMeta: Meta = {
  ...meta,
  places: {
    file: 'places.json',
    count: 2,
    min_confidence: 0.6,
    groups: ['Food & Drink', 'Shopping', 'Arts & Sights', 'Parks & Recreation', 'Everything else'],
  },
};

const placeRows: PlaceRow[] = [
  [-122.4192, 37.7568, 0, 'Foreign Cinema', 'Restaurant', '2534 Mission St, San Francisco', '+14156247559', 'https://x.com'],
  [-122.4141, 37.7623, 3, 'Dolores Park', null, null, null, null],
];

// Places that share a point, as Overture has them: four in one building (three groups), one alone, and one that is
// 0.000001 degrees of longitude from that building, which is another spot.
const stackRows: PlaceRow[] = [
  [-122.4, 37.79, 0, 'Alpha Cafe', 'Cafe', '1 Market St', null, null],
  [-122.4, 37.79, 1, 'Beta Books', null, null, null, null],
  [-122.4, 37.79, 0, 'Gamma Bar', null, null, null, null],
  [-122.4, 37.79, 4, 'Delta Office', null, null, null, null],
  [-122.41, 37.76, 3, 'Lone Park', null, null, null, null],
  [-122.400001, 37.79, 0, 'Next Door Cafe', null, null, null, null],
];

const stackMeta: Meta = { ...placesMeta, places: { ...placesMeta.places!, count: stackRows.length } };

const files: Record<string, unknown> = {
  'meta.json': meta,
  'neighborhoods.json': neighborhoods,
  'search.json': searchRows,
  'timelines/mission.json': { b1: tenants },
  'timelines/soma.json': { b2: otherTenants },
};

type StubOptions = {
  /** How many times a file fails with a 404 before it is served (Infinity: always). */
  failures?: Record<string, number>;
  /** Files served instead of the defaults. */
  overrides?: Record<string, unknown>;
  /** Files whose answer waits until the test calls `release`. */
  hold?: string[];
};

function stubData({ failures = {}, overrides = {}, hold = [] }: StubOptions = {}) {
  const served = { ...files, ...overrides };
  const remainingFailures = new Map(Object.entries(failures));
  const gates = new Map(
    hold.map((file) => {
      let open!: () => void;
      return [file, { opened: new Promise<void>((resolve) => (open = resolve)), open }] as const;
    }),
  );
  const fetchMock = vi.fn(async (url: string) => {
    const file = url.split('/data/')[1] ?? '';
    await gates.get(file)?.opened;
    const failuresLeft = remainingFailures.get(file) ?? 0;
    if (failuresLeft > 0) {
      remainingFailures.set(file, failuresLeft - 1);
      return new Response('', { status: 404 });
    }
    return new Response(JSON.stringify(served[file]));
  });
  vi.stubGlobal('fetch', fetchMock);
  return {
    fetchMock,
    release: (file: string) => gates.get(file)?.open(),
    /** How many times the file was asked for. */
    fetched: (file: string) => fetchMock.mock.calls.filter(([url]) => url.endsWith(`/data/${file}`)).length,
  };
}

/** Picks a building on the stand-in map, and waits until its businesses have loaded into the panel. */
async function pick(label: 'pick b1' | 'pick b2') {
  fireEvent.click(await screen.findByText(label));
  await waitFor(() => expect(screen.queryByText('Loading businesses…')).not.toBeInTheDocument());
}

/** Lets every answer that is on its way arrive and be handled, so a test can show a late answer changes nothing. */
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 25));
  });

const panelOf = () => screen.getByRole('complementary', { name: 'Building details' });

beforeEach(() => {
  clearTimelinesCache();
});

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

  it('fetches only meta.json and neighborhoods.json at start, in that order', async () => {
    const { fetchMock } = stubData();
    render(<App />);
    await screen.findByRole('slider', { name: 'Year' });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      `${import.meta.env.BASE_URL}data/meta.json`,
      `${import.meta.env.BASE_URL}data/neighborhoods.json`,
    ]);
  });

  it('shows a Reload button on the error screen that reloads the page', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    stubData({ failures: { 'neighborhoods.json': Infinity } });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Reload' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('shows a readable error naming the file that failed', async () => {
    stubData({ failures: { 'neighborhoods.json': Infinity } });
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent('neighborhoods.json');
  });

  it('shows the map, the slider at 2020 and the footer once loaded', async () => {
    stubData();
    const { container } = render(<App />);
    const slider = await screen.findByRole('slider', { name: 'Year' });
    expect(slider).toHaveValue('2020');
    expect(slider).toHaveAttribute('min', '2014');
    expect(slider).toHaveAttribute('max', '2026');
    expect(screen.getByTestId('map')).toHaveAttribute('data-year', '2020');
    expect(screen.getByTestId('map')).toHaveAttribute('data-tiles', 'buildings.pmtiles');
    expect(screen.getByTestId('map')).toHaveAttribute('data-bbox', '-122.43,37.74,-122.39,37.79');
    expect(container).toHaveTextContent('Registry as of 2026-12-14 · Overture release 2026-11-18.0');
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
  });

  it('invites a click until the first building has been selected, and not again after', async () => {
    stubData();
    render(<App />);
    const hint = await screen.findByTestId('map-hint');
    expect(hint).toHaveTextContent('Click a building to see who was registered there.');
    expect(hint).toHaveAttribute('role', 'note');
    await pick('pick b1');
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

  it('says the data covers all of San Francisco for the whole-city bundle', async () => {
    stubData({ overrides: { 'meta.json': { ...meta, area: 'san-francisco' } } });
    render(<App />);
    expect(await screen.findByText('Data covers all of San Francisco.')).toBeInTheDocument();
    expect(screen.queryByText(/so far/)).not.toBeInTheDocument();
  });

  it('folds an open phone legend away when a building is picked', async () => {
    vi.stubGlobal('innerWidth', 390);
    stubData();
    render(<App />);
    const legendButton = await screen.findByRole('button', { name: 'Legend' });
    fireEvent.click(legendButton);
    expect(screen.getByRole('heading', { name: 'Changes in 2020' })).toBeInTheDocument();
    await pick('pick b1');
    expect(screen.queryByRole('heading', { name: 'Changes in 2020' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Legend' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('shows the tenant type with the years in the panel', async () => {
    stubData();
    render(<App />);
    await pick('pick b1');
    const panel = panelOf();
    expect(panel).toHaveTextContent('Restaurant · registered since 1998');
    fireEvent.click(within(panel).getByRole('button', { name: 'Show 1 other record' }));
    expect(panel).toHaveTextContent('2014 to 2019');
    expect(panel).not.toHaveTextContent('· 2014 to 2019');
  });

  it('marks a business registered before the first year as here since, in the panel', async () => {
    stubData();
    render(<App />);
    await pick('pick b1');
    const panel = panelOf();
    expect(within(panel).getByTestId('badge-here-since')).toHaveTextContent('Here since 1998');
    expect(within(panel).getAllByTestId('years-track').length).toBeGreaterThan(0);
  });

  it('closes the panel on Escape', async () => {
    stubData();
    render(<App />);
    await pick('pick b1');
    expect(screen.getByRole('complementary', { name: 'Building details' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    expect(screen.getByTestId('map')).toHaveAttribute('data-selected', '');
  });

  it('opens the panel for a selected building and closes it again', async () => {
    stubData();
    render(<App />);
    await pick('pick b1');
    const panel = panelOf();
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
    await pick('pick b1');
    const panel = panelOf();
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
    await pick('pick b2');
    const panel = panelOf();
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
    await pick('pick b1');
    const panel = panelOf();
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
    await pick('pick b1');
    fireEvent.click(screen.getByRole('button', { name: 'Show 1 other record' }));
    expect(screen.getByText('Old Shop')).toBeInTheDocument();

    await pick('pick b2');
    const panel = panelOf();
    expect(panel).toHaveTextContent('1 OTHER ST San Francisco CA 94110');
    expect(panel).toHaveTextContent('1 active in 2020 · 2 in all');
    expect(within(panel).getByRole('button', { name: 'Show 1 other record' })).toHaveAttribute('aria-expanded', 'false');
    expect(within(panel).queryByText('Next Door Gym')).not.toBeInTheDocument();
  });

  it('closes the panel when the map reports a click on empty ground', async () => {
    stubData();
    render(<App />);
    await pick('pick b1');
    fireEvent.click(screen.getByText('pick nothing'));
    await waitFor(() => expect(screen.queryByRole('complementary')).not.toBeInTheDocument());
  });

  describe('the businesses of a neighborhood load when a building is selected', () => {
    it('shows the panel with Loading businesses… until timelines/<nb>.json arrives, then the tenants', async () => {
      const { release, fetched } = stubData({ hold: ['timelines/mission.json'] });
      render(<App />);
      fireEvent.click(await screen.findByText('pick b1'));
      const panel = panelOf();
      expect(within(panel).getByRole('status')).toHaveTextContent('Loading businesses…');
      expect(panel).not.toHaveTextContent('Foreign Cinema');
      expect(panel).not.toHaveTextContent('Nothing registered here');
      expect(screen.getByTestId('map')).toHaveAttribute('data-selected', 'b1');
      expect(fetched('timelines/mission.json')).toBe(1);

      release('timelines/mission.json');
      expect(await within(panel).findByText('Foreign Cinema')).toBeInTheDocument();
      expect(within(panel).queryByText('Loading businesses…')).not.toBeInTheDocument();
      expect(panel).toHaveTextContent('1 active in 2020 · 2 in all');
    });

    it('fetches only the neighborhood of the building, and nothing before a building is selected', async () => {
      const { fetched } = stubData();
      render(<App />);
      await screen.findByRole('slider', { name: 'Year' });
      expect(fetched('timelines/mission.json')).toBe(0);
      expect(fetched('timelines/soma.json')).toBe(0);
      await pick('pick b1');
      expect(fetched('timelines/mission.json')).toBe(1);
      expect(fetched('timelines/soma.json')).toBe(0);
    });

    it('opens a building of a neighborhood it already has without loading again', async () => {
      const { fetched } = stubData();
      render(<App />);
      await pick('pick b1');
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      fireEvent.click(screen.getByText('pick b1'));
      expect(screen.queryByText('Loading businesses…')).not.toBeInTheDocument();
      expect(panelOf()).toHaveTextContent('Foreign Cinema');
      expect(fetched('timelines/mission.json')).toBe(1);
    });

    it('says the businesses could not be loaded, with a Retry that asks again', async () => {
      const { fetched } = stubData({ failures: { 'timelines/mission.json': 1 } });
      render(<App />);
      fireEvent.click(await screen.findByText('pick b1'));
      expect(await screen.findByText('Could not load the businesses for this neighborhood.')).toBeInTheDocument();
      expect(panelOf()).not.toHaveTextContent('Nothing registered here');
      expect(fetched('timelines/mission.json')).toBe(1);

      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(await within(panelOf()).findByText('Foreign Cinema')).toBeInTheDocument();
      expect(screen.queryByText('Could not load the businesses for this neighborhood.')).not.toBeInTheDocument();
      expect(fetched('timelines/mission.json')).toBe(2);
    });

    it('ends with the second building when it is picked from another neighborhood while the first still loads', async () => {
      const { release } = stubData({ hold: ['timelines/mission.json', 'timelines/soma.json'] });
      render(<App />);
      fireEvent.click(await screen.findByText('pick b1'));
      fireEvent.click(screen.getByText('pick b2'));
      expect(screen.getByTestId('map')).toHaveAttribute('data-selected', 'b2');
      expect(screen.getByTestId('map')).toHaveAttribute('data-selected-nb', 'soma');
      expect(within(panelOf()).getByRole('status')).toHaveTextContent('Loading businesses…');

      // The first neighborhood answers while the second is awaited: the panel is still the second's loading one.
      release('timelines/mission.json');
      await waitFor(() => expect(panelOf()).not.toHaveTextContent('Foreign Cinema'));
      expect(within(panelOf()).getByRole('status')).toHaveTextContent('Loading businesses…');

      release('timelines/soma.json');
      expect(await within(panelOf()).findByText('Corner Cafe')).toBeInTheDocument();
      expect(panelOf()).toHaveTextContent('1 OTHER ST San Francisco CA 94110');
      expect(panelOf()).not.toHaveTextContent('Foreign Cinema');
    });

    it('ends with the second building when the first neighborhood answers last', async () => {
      const { release } = stubData({ hold: ['timelines/mission.json', 'timelines/soma.json'] });
      render(<App />);
      fireEvent.click(await screen.findByText('pick b1'));
      fireEvent.click(screen.getByText('pick b2'));
      release('timelines/soma.json');
      expect(await within(panelOf()).findByText('Corner Cafe')).toBeInTheDocument();
      release('timelines/mission.json');
      await settle();
      expect(panelOf()).toHaveTextContent('Corner Cafe');
      expect(panelOf()).not.toHaveTextContent('Foreign Cinema');
      expect(screen.getByTestId('map')).toHaveAttribute('data-selected', 'b2');
    });

    it('does not keep a panel for a building that was cleared while its neighborhood loaded', async () => {
      const { release } = stubData({ hold: ['timelines/mission.json'] });
      render(<App />);
      fireEvent.click(await screen.findByText('pick b1'));
      fireEvent.click(screen.getByText('pick nothing'));
      release('timelines/mission.json');
      await settle();
      expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    });
  });

  describe('storefront filter', () => {
    // b1 gets a landlord registered in 2016 (hidden by the filter) and a place Overture lists as permanently closed.
    // b2 is a landlord only, so with the filter on nothing is left there.
    const landlord: Tenant = {
      name: 'Mission Holdings LLC',
      address: '2534 MISSION ST San Francisco CA 94110',
      start: 2016,
      end: null,
      status: 'open',
      category: null,
      type: 'Real estate and rental',
      place: null,
      storefront: false,
      place_status: null,
    };
    const filteredTimelines = {
      b1: [
        { ...tenants[0]!, place: 'p1', storefront: true, place_status: 'permanently_closed' },
        { ...tenants[1]!, storefront: true, place_status: null },
        landlord,
      ],
      b2: [{ ...landlord, name: '1 Other St Partners', address: '1 OTHER ST San Francisco CA 94110' }],
    };
    // The summaries in neighborhoods.json follow from those tenants: the landlords register in 2016 (not storefronts).
    const filteredNeighborhoods = [
      neighborhood('mission', 'Mission', { 2014: [1, 0], 2016: [1, 0, 0, 0], 2019: [0, 1] }),
      neighborhood('soma', 'South of Market', { 2016: [1, 0, 0, 0] }),
    ];
    const stubFiltered = () =>
      stubData({
        overrides: {
          'neighborhoods.json': filteredNeighborhoods,
          'timelines/mission.json': { b1: filteredTimelines.b1 },
          'timelines/soma.json': { b2: filteredTimelines.b2 },
        },
      });
    const getSwitch = () => screen.getByRole('switch', { name: 'Storefront businesses only' });
    const stripTitle = (year: number): string | null =>
      screen
        .getAllByTestId('turnover-col')
        .find((element) => element.getAttribute('data-year') === String(year))
        ?.getAttribute('title') ?? null;

    it('starts on, in the legend card, and tells the map', async () => {
      stubFiltered();
      render(<App />);
      const legend = await screen.findByRole('region', { name: 'Legend' });
      expect(within(legend).getByRole('switch', { name: 'Storefront businesses only' })).toHaveAttribute('aria-checked', 'true');
      expect(screen.getByTestId('map')).toHaveAttribute('data-storefront-only', 'true');
    });

    it('follows the switch, and tells the map', async () => {
      stubFiltered();
      render(<App />);
      await screen.findByRole('switch', { name: 'Storefront businesses only' });
      fireEvent.click(getSwitch());
      expect(getSwitch()).toHaveAttribute('aria-checked', 'false');
      expect(screen.getByTestId('map')).toHaveAttribute('data-storefront-only', 'false');
      fireEvent.click(getSwitch());
      expect(getSwitch()).toHaveAttribute('aria-checked', 'true');
      expect(screen.getByTestId('map')).toHaveAttribute('data-storefront-only', 'true');
    });

    it('counts only storefronts in the strip and the slider text, and every registration once it is off', async () => {
      stubFiltered();
      render(<App />);
      const slider = await screen.findByRole('slider', { name: 'Year' });
      expect(stripTitle(2016)).toBe('2016: 0 registered, 0 closed');
      fireEvent.change(slider, { target: { value: '2016' } });
      expect(slider).toHaveAttribute('aria-valuetext', '2016: 0 registered, 0 closed');

      fireEvent.click(getSwitch());
      // The landlords of both buildings now count.
      expect(stripTitle(2016)).toBe('2016: 2 registered, 0 closed');
      expect(slider).toHaveAttribute('aria-valuetext', '2016: 2 registered, 0 closed');
    });

    it('lists only the storefronts in the panel, with the hidden count, and shows everyone when switched off', async () => {
      stubFiltered();
      render(<App />);
      await pick('pick b1');
      const panel = panelOf();
      expect(panel).toHaveTextContent('1 active in 2020 · 2 in all');
      expect(within(panel).getAllByTestId('tenant-name').map((name) => name.textContent)).toEqual(['Foreign Cinema']);
      expect(within(panel).getByText('1 non-storefront registration hidden.')).toBeInTheDocument();

      fireEvent.click(getSwitch());
      expect(panel).toHaveTextContent('2 active in 2020 · 3 in all');
      expect(within(panel).getAllByTestId('tenant-name').map((name) => name.textContent)).toEqual([
        'Foreign Cinema',
        'Mission Holdings LLC',
      ]);
      expect(within(panel).queryByText(/non-storefront registrations? hidden/)).not.toBeInTheDocument();
    });

    it('has Show all in the panel turn the switch off', async () => {
      stubFiltered();
      render(<App />);
      await pick('pick b2');
      const panel = panelOf();
      expect(panel).toHaveTextContent('No storefront business registered here in 2020.');
      expect(panel).toHaveTextContent('0 active in 2020 · 0 in all');
      fireEvent.click(within(panel).getByRole('button', { name: 'Show all' }));
      expect(getSwitch()).toHaveAttribute('aria-checked', 'false');
      expect(screen.getByTestId('map')).toHaveAttribute('data-storefront-only', 'false');
      expect(panel).toHaveTextContent('1 active in 2020 · 1 in all');
      expect(within(panel).getByText('1 Other St Partners')).toBeInTheDocument();
      expect(within(panel).queryByRole('button', { name: 'Show all' })).not.toBeInTheDocument();
    });

    it('keeps keyboard focus in the panel when Show all removes itself', async () => {
      stubFiltered();
      render(<App />);
      await pick('pick b2');
      const panel = panelOf();
      const showAll = within(panel).getByRole('button', { name: 'Show all' });
      showAll.focus();
      expect(showAll).toHaveFocus();
      fireEvent.click(showAll);
      expect(showAll).not.toBeInTheDocument();
      expect(within(panel).getByRole('heading', { name: '1 OTHER ST San Francisco CA 94110' })).toHaveFocus();
      expect(document.body).not.toHaveFocus();
    });

    it('comes back as it was after the switch goes off and on again, with the other records collapsed', async () => {
      stubFiltered();
      render(<App />);
      await pick('pick b1');
      const panel = panelOf();
      const snapshot = () => ({
        count: panel.querySelector('.tenant-count')?.textContent,
        active: within(panel).getAllByTestId('tenant-name').map((name) => name.textContent),
        hiddenNote: within(panel).queryByText('1 non-storefront registration hidden.') !== null,
        showAll: within(panel).queryByRole('button', { name: 'Show all' }) !== null,
        otherRecords: within(panel).getByRole('button', { name: /other record/ }).textContent,
        expanded: within(panel).getByRole('button', { name: /other record/ }).getAttribute('aria-expanded'),
      });
      const before = snapshot();
      expect(before).toEqual({
        count: '1 active in 2020 · 2 in all',
        active: ['Foreign Cinema'],
        hiddenNote: true,
        showAll: true,
        otherRecords: 'Show 1 other record',
        expanded: 'false',
      });

      fireEvent.click(within(panel).getByRole('button', { name: 'Show 1 other record' }));
      expect(within(panel).getByText('Old Shop')).toBeInTheDocument();

      fireEvent.click(getSwitch());
      expect(getSwitch()).toHaveAttribute('aria-checked', 'false');
      expect(panel).toHaveTextContent('2 active in 2020 · 3 in all');
      expect(within(panel).queryByText('1 non-storefront registration hidden.')).not.toBeInTheDocument();
      expect(within(panel).queryByRole('button', { name: 'Show all' })).not.toBeInTheDocument();

      fireEvent.click(getSwitch());
      expect(getSwitch()).toHaveAttribute('aria-checked', 'true');
      expect(snapshot()).toEqual(before);
      expect(within(panel).queryByText('Old Shop')).not.toBeInTheDocument();
    });

    it('collapses the open other records when the switch changes', async () => {
      stubFiltered();
      render(<App />);
      await pick('pick b1');
      const panel = panelOf();
      fireEvent.click(within(panel).getByRole('button', { name: 'Show 1 other record' }));
      expect(within(panel).getByText('Old Shop')).toBeInTheDocument();

      fireEvent.click(getSwitch());
      expect(within(panel).getByRole('button', { name: 'Show 1 other record' })).toHaveAttribute('aria-expanded', 'false');
      expect(within(panel).queryByText('Old Shop')).not.toBeInTheDocument();
    });

    it('warns in the panel about a place Overture lists as permanently closed', async () => {
      stubFiltered();
      render(<App />);
      await pick('pick b1');
      const panel = panelOf();
      expect(within(panel).getAllByText('Overture lists this place as permanently closed.')).toHaveLength(1);
    });

    it('still works with data from before the storefront fields: every tenant counts as a storefront', async () => {
      stubData();
      render(<App />);
      await pick('pick b1');
      const panel = panelOf();
      expect(panel).toHaveTextContent('1 active in 2020 · 2 in all');
      expect(within(panel).queryByText(/non-storefront registrations? hidden/)).not.toBeInTheDocument();
      expect(within(panel).queryByTestId('tenant-note')).not.toBeInTheDocument();
    });
  });

  describe('neighborhood picker', () => {
    const getPicker = () => screen.getByRole('combobox', { name: 'Neighborhood' });
    const choose = (value: string) => fireEvent.change(getPicker(), { target: { value } });
    const stripTitle = (year: number): string | null =>
      screen
        .getAllByTestId('turnover-col')
        .find((element) => element.getAttribute('data-year') === String(year))
        ?.getAttribute('title') ?? null;
    const slider = () => screen.getByRole('slider', { name: 'Year' });
    const map = () => screen.getByTestId('map');

    it('starts on All of San Francisco, with the summary of the year and no request to the map', async () => {
      stubData();
      render(<App />);
      await screen.findByRole('slider', { name: 'Year' });
      expect(getPicker()).toHaveValue('');
      expect(screen.getByText('All of San Francisco, 2020: 0 registered, 0 closed')).toBeInTheDocument();
      expect(map()).toHaveAttribute('data-focus-bbox', '');
      expect(map()).toHaveAttribute('data-focus-nonce', '');
    });

    it('lists the neighborhoods of neighborhoods.json after All of San Francisco', async () => {
      stubData();
      render(<App />);
      await screen.findByRole('slider', { name: 'Year' });
      expect(within(getPicker()).getAllByRole('option').map((option) => option.textContent)).toEqual([
        'All of San Francisco',
        'Mission',
        'South of Market',
      ]);
    });

    it('scopes the strip, the slider text and the summary to the chosen neighborhood', async () => {
      stubData();
      render(<App />);
      await screen.findByRole('slider', { name: 'Year' });
      fireEvent.change(slider(), { target: { value: '2016' } });
      expect(stripTitle(2016)).toBe('2016: 1 registered, 0 closed');
      expect(screen.getByText('All of San Francisco, 2016: 1 registered, 0 closed')).toBeInTheDocument();

      choose('mission');
      expect(getPicker()).toHaveValue('mission');
      expect(stripTitle(2016)).toBe('2016: 0 registered, 0 closed');
      expect(stripTitle(2014)).toBe('2014: 1 registered, 0 closed');
      expect(stripTitle(2024)).toBe('2024: 0 registered, 0 closed');
      expect(slider()).toHaveAttribute('aria-valuetext', '2016: 0 registered, 0 closed');
      expect(screen.getByText('Mission, 2016: 0 registered, 0 closed')).toBeInTheDocument();

      choose('soma');
      expect(stripTitle(2016)).toBe('2016: 1 registered, 0 closed');
      expect(stripTitle(2014)).toBe('2014: 0 registered, 0 closed');
      expect(stripTitle(2024)).toBe('2024: 1 registered, 0 closed');
      expect(slider()).toHaveAttribute('aria-valuetext', '2016: 1 registered, 0 closed');
      expect(screen.getByText('South of Market, 2016: 1 registered, 0 closed')).toBeInTheDocument();

      choose('');
      expect(stripTitle(2014)).toBe('2014: 1 registered, 0 closed');
      expect(stripTitle(2024)).toBe('2024: 1 registered, 0 closed');
      expect(screen.getByText('All of San Francisco, 2016: 1 registered, 0 closed')).toBeInTheDocument();
    });

    it('says in the summary the numbers of the strip for the selected year, as the year moves', async () => {
      stubData();
      render(<App />);
      await screen.findByRole('slider', { name: 'Year' });
      choose('mission');
      for (const [year, summary] of [
        [2014, 'Mission, 2014: 1 registered, 0 closed'],
        [2019, 'Mission, 2019: 0 registered, 1 closed'],
        [2022, 'Mission, 2022: 0 registered, 0 closed'],
      ] as const) {
        fireEvent.change(slider(), { target: { value: String(year) } });
        expect(screen.getByText(summary)).toBeInTheDocument();
        expect(stripTitle(year)).toBe(summary.replace('Mission, ', ''));
      }
    });

    describe('with the storefront switch', () => {
      // The landlords register in 2016 in both neighborhoods: they count unless the switch is on.
      const filteredNeighborhoods = [
        neighborhood('mission', 'Mission', { 2014: [1, 0], 2016: [1, 0, 0, 0], 2019: [0, 1] }, MISSION_BBOX),
        neighborhood('soma', 'South of Market', { 2016: [2, 0, 0, 0] }, SOMA_BBOX),
      ];
      const getSwitch = () => screen.getByRole('switch', { name: 'Storefront businesses only' });

      it('counts storefronts only while it is on, in the strip and in the summary alike', async () => {
        stubData({ overrides: { 'neighborhoods.json': filteredNeighborhoods } });
        render(<App />);
        await screen.findByRole('slider', { name: 'Year' });
        fireEvent.change(slider(), { target: { value: '2016' } });
        expect(screen.getByText('All of San Francisco, 2016: 0 registered, 0 closed')).toBeInTheDocument();
        expect(stripTitle(2016)).toBe('2016: 0 registered, 0 closed');

        fireEvent.click(getSwitch());
        expect(screen.getByText('All of San Francisco, 2016: 3 registered, 0 closed')).toBeInTheDocument();
        expect(stripTitle(2016)).toBe('2016: 3 registered, 0 closed');

        choose('soma');
        expect(screen.getByText('South of Market, 2016: 2 registered, 0 closed')).toBeInTheDocument();
        expect(stripTitle(2016)).toBe('2016: 2 registered, 0 closed');
        expect(slider()).toHaveAttribute('aria-valuetext', '2016: 2 registered, 0 closed');

        fireEvent.click(getSwitch());
        expect(screen.getByText('South of Market, 2016: 0 registered, 0 closed')).toBeInTheDocument();
        expect(stripTitle(2016)).toBe('2016: 0 registered, 0 closed');
      });
    });

    it('asks the map to fit the neighborhood’s bbox, and to fit again for each choice', async () => {
      stubData();
      render(<App />);
      await screen.findByRole('slider', { name: 'Year' });
      choose('mission');
      expect(map()).toHaveAttribute('data-focus-bbox', MISSION_BBOX.join(','));
      const first = Number(map().getAttribute('data-focus-nonce'));

      choose('soma');
      expect(map()).toHaveAttribute('data-focus-bbox', SOMA_BBOX.join(','));
      const second = Number(map().getAttribute('data-focus-nonce'));
      expect(second).not.toBe(first);

      choose('mission');
      expect(map()).toHaveAttribute('data-focus-bbox', MISSION_BBOX.join(','));
      expect(Number(map().getAttribute('data-focus-nonce'))).not.toBe(second);
    });

    it('fits the whole bbox of the data for All of San Francisco, with a new request', async () => {
      stubData();
      render(<App />);
      await screen.findByRole('slider', { name: 'Year' });
      choose('mission');
      const before = Number(map().getAttribute('data-focus-nonce'));
      choose('');
      expect(map()).toHaveAttribute('data-focus-bbox', meta.bbox.join(','));
      expect(Number(map().getAttribute('data-focus-nonce'))).not.toBe(before);
    });

    it('does not ask for a new fit when the year or the switch changes', async () => {
      stubData();
      render(<App />);
      await screen.findByRole('slider', { name: 'Year' });
      choose('mission');
      const nonce = map().getAttribute('data-focus-nonce');
      fireEvent.change(slider(), { target: { value: '2018' } });
      fireEvent.click(screen.getByRole('switch', { name: 'Storefront businesses only' }));
      expect(map()).toHaveAttribute('data-focus-nonce', nonce);
    });

    it('only scopes the strip: the selection and its panel stay as they were', async () => {
      stubData();
      render(<App />);
      await pick('pick b2');
      choose('mission');
      expect(map()).toHaveAttribute('data-selected', 'b2');
      expect(panelOf()).toHaveTextContent('Corner Cafe');
      choose('');
      expect(map()).toHaveAttribute('data-selected', 'b2');
      expect(panelOf()).toHaveTextContent('Corner Cafe');
    });

    it('fetches nothing when a neighborhood is chosen', async () => {
      const { fetchMock } = stubData();
      render(<App />);
      await screen.findByRole('slider', { name: 'Year' });
      const calls = fetchMock.mock.calls.length;
      choose('mission');
      choose('');
      expect(fetchMock.mock.calls.length).toBe(calls);
    });
  });

  describe('places', () => {
    const withPlaces = { overrides: { 'meta.json': placesMeta, 'places.json': placeRows } };
    const mapOf = () => screen.getByTestId('map');

    it('selecting a place clears the building selection and closes the building panel', async () => {
      stubData();
      render(<App />);
      await pick('pick b1');
      expect(mapOf()).toHaveAttribute('data-selected', 'b1');
      expect(panelOf()).toBeInTheDocument();

      fireEvent.click(screen.getByText('pick place 1'));
      expect(mapOf()).toHaveAttribute('data-selected', '');
      expect(mapOf()).toHaveAttribute('data-selected-place', '1');
      expect(screen.queryByRole('complementary', { name: 'Building details' })).not.toBeInTheDocument();
    });

    it('selecting a building clears the place selection', async () => {
      stubData();
      render(<App />);
      fireEvent.click(await screen.findByText('pick place 1'));
      expect(mapOf()).toHaveAttribute('data-selected-place', '1');

      await pick('pick b2');
      expect(mapOf()).toHaveAttribute('data-selected', 'b2');
      expect(mapOf()).toHaveAttribute('data-selected-place', '');
    });

    it('a click on empty ground clears the place, and the building', async () => {
      stubData();
      render(<App />);
      fireEvent.click(await screen.findByText('pick place 0'));
      fireEvent.click(screen.getByText('pick nothing'));
      expect(mapOf()).toHaveAttribute('data-selected-place', '');
      expect(mapOf()).toHaveAttribute('data-selected', '');
    });

    it('moves from one place to another', async () => {
      stubData();
      render(<App />);
      fireEvent.click(await screen.findByText('pick place 1'));
      fireEvent.click(screen.getByText('pick place 0'));
      expect(mapOf()).toHaveAttribute('data-selected-place', '0');
    });

    it('reporting no place clears the place and leaves the building selection as it is', async () => {
      stubData();
      render(<App />);
      await pick('pick b1');
      fireEvent.click(screen.getByText('clear place'));
      expect(mapOf()).toHaveAttribute('data-selected', 'b1');
      fireEvent.click(screen.getByText('pick place 1'));
      fireEvent.click(screen.getByText('clear place'));
      expect(mapOf()).toHaveAttribute('data-selected-place', '');
      expect(mapOf()).toHaveAttribute('data-selected', '');
    });

    it('a building found by address clears the place selection', async () => {
      stubData();
      render(<App />);
      fireEvent.click(await screen.findByText('pick place 1'));
      const search = screen.getByRole('combobox', { name: 'Search address' });
      fireEvent.focus(search);
      fireEvent.change(search, { target: { value: '2534 mis' } });
      fireEvent.click(await screen.findByRole('option', { name: '2534 MISSION ST San Francisco CA 94110' }));
      expect(mapOf()).toHaveAttribute('data-selected', 'b1');
      expect(mapOf()).toHaveAttribute('data-selected-place', '');
    });

    it('does not count a place as the first building picked: the invitation to click a building stays', async () => {
      stubData();
      render(<App />);
      fireEvent.click(await screen.findByText('pick place 1'));
      expect(screen.getByTestId('map-hint')).toBeInTheDocument();
    });

    it('asks for no places and gives the map none when the bundle has no places', async () => {
      const { fetched } = stubData();
      render(<App />);
      await screen.findByRole('slider', { name: 'Year' });
      await settle();
      expect(fetched('places.json')).toBe(0);
      expect(mapOf()).toHaveAttribute('data-place-rows', '');
    });

    it('fetches places.json once the bundle says it has places, after the two files of the start, and gives the rows to the map', async () => {
      const { fetchMock, fetched } = stubData(withPlaces);
      render(<App />);
      await screen.findByRole('slider', { name: 'Year' });
      await waitFor(() => expect(mapOf()).toHaveAttribute('data-place-rows', '2'));
      expect(fetched('places.json')).toBe(1);
      expect(fetchMock.mock.calls.map(([url]) => url.split('/data/')[1])).toEqual(['meta.json', 'neighborhoods.json', 'places.json']);
    });

    it('starts with the places on and every group shown', async () => {
      stubData(withPlaces);
      render(<App />);
      await screen.findByRole('slider', { name: 'Year' });
      expect(mapOf()).toHaveAttribute('data-places-visible', 'true');
      expect(mapOf()).toHaveAttribute('data-place-group', '');
    });

    it('keeps the buildings map working while places.json is slow: the map has no rows yet', async () => {
      const { release } = stubData({ ...withPlaces, hold: ['places.json'] });
      render(<App />);
      await pick('pick b1');
      expect(mapOf()).toHaveAttribute('data-place-rows', '');
      expect(panelOf()).toBeInTheDocument();
      release('places.json');
      await waitFor(() => expect(mapOf()).toHaveAttribute('data-place-rows', '2'));
    });

    it('keeps the buildings map working when places.json fails, and does not ask again by itself', async () => {
      const { fetched } = stubData({ ...withPlaces, failures: { 'places.json': Infinity } });
      render(<App />);
      await screen.findByRole('slider', { name: 'Year' });
      await settle();
      expect(mapOf()).toHaveAttribute('data-place-rows', '');
      await pick('pick b1');
      expect(panelOf()).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(fetched('places.json')).toBe(1);
    });

    describe('the chips', () => {
      const chipRow = () => screen.getByRole('group', { name: 'Places on the map' });
      const chipNamed = (name: string) => within(chipRow()).getByRole('button', { name });

      it('shows neither chips nor card when the bundle has no places', async () => {
        stubData();
        render(<App />);
        fireEvent.click(await screen.findByText('pick place 1'));
        expect(screen.queryByRole('group', { name: 'Places on the map' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Places' })).not.toBeInTheDocument();
        expect(screen.queryByRole('complementary', { name: 'Place details' })).not.toBeInTheDocument();
      });

      /** The places have arrived, so the groups are offered. */
      const arrived = () => waitFor(() => expect(mapOf()).toHaveAttribute('data-place-rows', '2'));

      it('shows the Places toggle on, and All, when the bundle has places', async () => {
        stubData(withPlaces);
        render(<App />);
        await arrived();
        expect(chipNamed('Places')).toHaveAttribute('aria-pressed', 'true');
        expect(chipNamed('All')).toHaveAttribute('aria-pressed', 'true');
        expect(within(chipRow()).getAllByRole('button')).toHaveLength(7);
      });

      it('passes the chosen group to the map, and All as no group', async () => {
        stubData(withPlaces);
        render(<App />);
        await arrived();
        fireEvent.click(chipNamed('Shopping'));
        expect(mapOf()).toHaveAttribute('data-place-group', '1');
        expect(chipNamed('Shopping')).toHaveAttribute('aria-pressed', 'true');
        expect(chipNamed('All')).toHaveAttribute('aria-pressed', 'false');
        fireEvent.click(chipNamed('Food & Drink'));
        expect(mapOf()).toHaveAttribute('data-place-group', '0');
        fireEvent.click(chipNamed('All'));
        expect(mapOf()).toHaveAttribute('data-place-group', '');
        expect(chipNamed('All')).toHaveAttribute('aria-pressed', 'true');
      });

      it('shows a chip for a group that has no places, the map shows nothing for it, and there is no error', async () => {
        stubData(withPlaces);
        render(<App />);
        await arrived();
        fireEvent.click(chipNamed('Everything else'));
        expect(mapOf()).toHaveAttribute('data-place-group', '4');
        expect(chipNamed('Everything else')).toHaveAttribute('aria-pressed', 'true');
        expect(screen.queryByText('Places are unavailable.')).not.toBeInTheDocument();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      });

      it('hides the dots when the toggle is pressed, and the other chips with them, and shows them again', async () => {
        stubData(withPlaces);
        render(<App />);
        await arrived();
        fireEvent.click(chipNamed('Parks & Recreation'));
        fireEvent.click(chipNamed('Places'));
        expect(mapOf()).toHaveAttribute('data-places-visible', 'false');
        expect(chipNamed('Places')).toHaveAttribute('aria-pressed', 'false');
        expect(within(chipRow()).getAllByRole('button')).toHaveLength(1);
        fireEvent.click(chipNamed('Places'));
        expect(mapOf()).toHaveAttribute('data-places-visible', 'true');
        expect(within(chipRow()).getAllByRole('button')).toHaveLength(7);
        // The group that was chosen is still the one.
        expect(mapOf()).toHaveAttribute('data-place-group', '3');
        expect(chipNamed('Parks & Recreation')).toHaveAttribute('aria-pressed', 'true');
      });

      it('does not fetch the places again when they are switched off and on', async () => {
        const { fetched } = stubData(withPlaces);
        render(<App />);
        await waitFor(() => expect(mapOf()).toHaveAttribute('data-place-rows', '2'));
        fireEvent.click(chipNamed('Places'));
        fireEvent.click(chipNamed('Places'));
        await settle();
        expect(fetched('places.json')).toBe(1);
      });

      it('says that the places load, offers no group yet, and the map keeps working', async () => {
        const { release } = stubData({ ...withPlaces, hold: ['places.json'] });
        render(<App />);
        await screen.findByRole('slider', { name: 'Year' });
        expect(within(chipRow()).getByRole('status')).toHaveTextContent('Loading places…');
        expect(within(chipRow()).getAllByRole('button')).toHaveLength(1);
        release('places.json');
        await waitFor(() => expect(within(chipRow()).getByRole('status')).toBeEmptyDOMElement());
        expect(mapOf()).toHaveAttribute('data-place-rows', '2');
        expect(within(chipRow()).getAllByRole('button')).toHaveLength(7);
      });

      it('says that the places are unavailable, with Retry, and asks again only when Retry is pressed', async () => {
        const { fetched } = stubData({ ...withPlaces, failures: { 'places.json': 1 } });
        render(<App />);
        await waitFor(() => expect(within(chipRow()).getByRole('status')).toHaveTextContent('Places are unavailable.'));
        await settle();
        expect(fetched('places.json')).toBe(1);
        expect(mapOf()).toHaveAttribute('data-place-rows', '');
        expect(within(chipRow()).queryByRole('button', { name: 'All' })).not.toBeInTheDocument();
        fireEvent.click(within(chipRow()).getByRole('button', { name: 'Retry' }));
        await waitFor(() => expect(mapOf()).toHaveAttribute('data-place-rows', '2'));
        expect(fetched('places.json')).toBe(2);
        expect(within(chipRow()).getByRole('status')).toBeEmptyDOMElement();
        expect(within(chipRow()).queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
      });
    });

    describe('the card', () => {
      const cardOf = () => screen.getByRole('complementary', { name: 'Place details' });
      const noCard = () => expect(screen.queryByRole('complementary', { name: 'Place details' })).not.toBeInTheDocument();
      const chipNamed = (name: string) => within(screen.getByRole('group', { name: 'Places on the map' })).getByRole('button', { name });
      /** Picks a place on the stand-in map, once the places have arrived. */
      const pickPlace = async (label: 'pick place 0' | 'pick place 1') => {
        await waitFor(() => expect(mapOf()).toHaveAttribute('data-place-rows', '2'));
        fireEvent.click(screen.getByText(label));
      };

      it('opens for the chosen place, with its details and the release of the data', async () => {
        stubData(withPlaces);
        render(<App />);
        await pickPlace('pick place 0');
        const card = cardOf();
        expect(within(card).getByRole('heading', { name: 'Foreign Cinema' })).toBeInTheDocument();
        expect(within(card).getByText('Food & Drink')).toBeInTheDocument();
        expect(within(card).getByText('2534 Mission St, San Francisco')).toBeInTheDocument();
        expect(within(card).getByRole('link', { name: '(415) 624-7559' })).toHaveAttribute('href', 'tel:+14156247559');
        expect(within(card).getByRole('link', { name: 'x.com' })).toHaveAttribute('href', 'https://x.com/');
        expect(within(card).getByText('From Overture Maps, release 2026-11-18.0. Shown for today, not for the selected year.')).toBeInTheDocument();
      });

      it('shows a place with only a name, with no empty lines', async () => {
        stubData(withPlaces);
        render(<App />);
        await pickPlace('pick place 1');
        expect(within(cardOf()).getByRole('heading', { name: 'Dolores Park' })).toBeInTheDocument();
        expect(within(cardOf()).getByText('Parks & Recreation')).toBeInTheDocument();
        expect(within(cardOf()).queryByRole('link')).not.toBeInTheDocument();
      });

      it('takes the place of the building panel, and the building panel takes its place back', async () => {
        stubData(withPlaces);
        render(<App />);
        await pick('pick b1');
        expect(panelOf()).toBeInTheDocument();
        noCard();
        await pickPlace('pick place 1');
        expect(cardOf()).toBeInTheDocument();
        expect(screen.queryByRole('complementary', { name: 'Building details' })).not.toBeInTheDocument();
        expect(screen.getAllByRole('complementary')).toHaveLength(1);
        await pick('pick b2');
        noCard();
        expect(panelOf()).toBeInTheDocument();
      });

      it('moves from one place to another', async () => {
        stubData(withPlaces);
        render(<App />);
        await pickPlace('pick place 1');
        fireEvent.click(screen.getByText('pick place 0'));
        expect(within(cardOf()).getByRole('heading', { name: 'Foreign Cinema' })).toBeInTheDocument();
        expect(screen.getAllByRole('complementary')).toHaveLength(1);
      });

      it('closes from the × button, and clears the place on the map', async () => {
        stubData(withPlaces);
        render(<App />);
        await pickPlace('pick place 0');
        expect(mapOf()).toHaveAttribute('data-selected-place', '0');
        fireEvent.click(within(cardOf()).getByRole('button', { name: 'Close' }));
        noCard();
        expect(mapOf()).toHaveAttribute('data-selected-place', '');
      });

      it('closes with Escape, and clears the place on the map', async () => {
        stubData(withPlaces);
        render(<App />);
        await pickPlace('pick place 1');
        fireEvent.keyDown(document, { key: 'Escape' });
        noCard();
        expect(mapOf()).toHaveAttribute('data-selected-place', '');
      });

      it('closes when empty ground is clicked, and when a building is', async () => {
        stubData(withPlaces);
        render(<App />);
        await pickPlace('pick place 1');
        fireEvent.click(screen.getByText('pick nothing'));
        noCard();
        fireEvent.click(screen.getByText('pick place 1'));
        await pick('pick b1');
        noCard();
      });

      it('has no card until the places have arrived, and then shows the place that was chosen', async () => {
        const { release } = stubData({ ...withPlaces, hold: ['places.json'] });
        render(<App />);
        fireEvent.click(await screen.findByText('pick place 1'));
        noCard();
        release('places.json');
        expect(await screen.findByRole('complementary', { name: 'Place details' })).toBeInTheDocument();
      });

      it('shows no card for a place the rows do not have', async () => {
        stubData({ overrides: { 'meta.json': placesMeta, 'places.json': [placeRows[1]] } });
        render(<App />);
        await waitFor(() => expect(mapOf()).toHaveAttribute('data-place-rows', '1'));
        fireEvent.click(screen.getByText('pick place 1'));
        noCard();
      });

      it('closes when the places are switched off', async () => {
        stubData(withPlaces);
        render(<App />);
        await pickPlace('pick place 1');
        fireEvent.click(chipNamed('Places'));
        noCard();
        expect(mapOf()).toHaveAttribute('data-selected-place', '');
      });

      it('closes when another group is chosen that the place is not in, and stays for its own group and for All', async () => {
        stubData(withPlaces);
        render(<App />);
        await pickPlace('pick place 1');
        fireEvent.click(chipNamed('Parks & Recreation'));
        expect(cardOf()).toBeInTheDocument();
        fireEvent.click(chipNamed('All'));
        expect(cardOf()).toBeInTheDocument();
        fireEvent.click(chipNamed('Shopping'));
        noCard();
        expect(mapOf()).toHaveAttribute('data-selected-place', '');
      });

      it('leaves the building selection alone when a group is chosen', async () => {
        stubData(withPlaces);
        render(<App />);
        await pick('pick b1');
        fireEvent.click(chipNamed('Shopping'));
        expect(mapOf()).toHaveAttribute('data-selected', 'b1');
        expect(panelOf()).toBeInTheDocument();
      });

      describe('the places at one spot', () => {
        const withStacks = { overrides: { 'meta.json': stackMeta, 'places.json': stackRows } };
        /** Picks the dot of a row on the stand-in map, once the places have arrived. */
        const pickRow = async (index: number) => {
          await waitFor(() => expect(mapOf()).toHaveAttribute('data-place-rows', String(stackRows.length)));
          fireEvent.click(screen.getByText(`pick row ${index}`));
        };
        const heading = () => within(cardOf()).getByRole('heading', { level: 2 }).textContent;
        const next = () => within(cardOf()).getByRole('button', { name: 'Next place at this spot' });
        const previous = () => within(cardOf()).getByRole('button', { name: 'Previous place at this spot' });
        const noStepper = () => {
          expect(screen.queryByText(/at this spot/)).not.toBeInTheDocument();
          expect(screen.queryByRole('button', { name: /place at this spot/ })).not.toBeInTheDocument();
        };

        it('says 1 of 4 for a place that shares its point with three others, from whichever of them is picked', async () => {
          stubData(withStacks);
          render(<App />);
          await pickRow(0);
          expect(heading()).toBe('Alpha Cafe');
          expect(within(cardOf()).getByText('1 of 4 at this spot')).toBeInTheDocument();
          fireEvent.click(screen.getByText('pick row 2'));
          expect(heading()).toBe('Gamma Bar');
          expect(within(cardOf()).getByText('3 of 4 at this spot')).toBeInTheDocument();
        });

        it('shows the next place of the spot with Next, in index order', async () => {
          stubData(withStacks);
          render(<App />);
          await pickRow(0);
          fireEvent.click(next());
          expect(heading()).toBe('Beta Books');
          expect(within(cardOf()).getByText('2 of 4 at this spot')).toBeInTheDocument();
          fireEvent.click(next());
          expect(heading()).toBe('Gamma Bar');
          expect(within(cardOf()).getByText('3 of 4 at this spot')).toBeInTheDocument();
          fireEvent.click(next());
          expect(heading()).toBe('Delta Office');
          expect(within(cardOf()).getByText('4 of 4 at this spot')).toBeInTheDocument();
        });

        it('wraps from the last place to the first with Next', async () => {
          stubData(withStacks);
          render(<App />);
          await pickRow(3);
          expect(within(cardOf()).getByText('4 of 4 at this spot')).toBeInTheDocument();
          fireEvent.click(next());
          expect(heading()).toBe('Alpha Cafe');
          expect(within(cardOf()).getByText('1 of 4 at this spot')).toBeInTheDocument();
        });

        it('goes back with Previous, and wraps from the first place to the last', async () => {
          stubData(withStacks);
          render(<App />);
          await pickRow(1);
          fireEvent.click(previous());
          expect(heading()).toBe('Alpha Cafe');
          expect(within(cardOf()).getByText('1 of 4 at this spot')).toBeInTheDocument();
          fireEvent.click(previous());
          expect(heading()).toBe('Delta Office');
          expect(within(cardOf()).getByText('4 of 4 at this spot')).toBeInTheDocument();
          fireEvent.click(previous());
          expect(heading()).toBe('Gamma Bar');
        });

        it('shows the details of each place it steps to, not those of the first', async () => {
          stubData(withStacks);
          render(<App />);
          await pickRow(0);
          expect(within(cardOf()).getByText('1 Market St')).toBeInTheDocument();
          expect(within(cardOf()).getByText('Food & Drink')).toBeInTheDocument();
          fireEvent.click(next());
          expect(within(cardOf()).queryByText('1 Market St')).not.toBeInTheDocument();
          expect(within(cardOf()).getByText('Shopping')).toBeInTheDocument();
          expect(within(cardOf()).queryByText('Food & Drink')).not.toBeInTheDocument();
        });

        it('rings the place that was stepped to: the map is told its row index', async () => {
          stubData(withStacks);
          render(<App />);
          await pickRow(0);
          expect(mapOf()).toHaveAttribute('data-selected-place', '0');
          fireEvent.click(next());
          expect(mapOf()).toHaveAttribute('data-selected-place', '1');
          fireEvent.click(previous());
          fireEvent.click(previous());
          expect(mapOf()).toHaveAttribute('data-selected-place', '3');
        });

        it('does not move the camera: the map keeps the very point it was given, in every step, wrap-around included', async () => {
          stubData(withStacks);
          render(<App />);
          await pickRow(0);
          const point = [mapOf().getAttribute('data-selected-place-cx'), mapOf().getAttribute('data-selected-place-cy')];
          expect(point).toEqual(['-122.4', '37.79']);
          for (const step of [next, next, next, next, previous, previous]) {
            fireEvent.click(step());
            expect([mapOf().getAttribute('data-selected-place-cx'), mapOf().getAttribute('data-selected-place-cy')]).toEqual(point);
          }
        });

        it('keeps the focus on the button that was pressed, so a keyboard user can step on', async () => {
          stubData(withStacks);
          render(<App />);
          await pickRow(0);
          const button = next();
          button.focus();
          fireEvent.click(button);
          expect(heading()).toBe('Beta Books');
          expect(button).toBeInTheDocument();
          expect(next()).toBe(button);
          expect(button).toHaveFocus();
        });

        it('shows no stepper for a place that is alone at its point', async () => {
          stubData(withStacks);
          render(<App />);
          await pickRow(4);
          expect(heading()).toBe('Lone Park');
          noStepper();
        });

        it('treats a place 0.000001 degrees away as another spot: no stepper for it, and it is not in the stack of its neighbours', async () => {
          stubData(withStacks);
          render(<App />);
          await pickRow(5);
          expect(heading()).toBe('Next Door Cafe');
          noStepper();
          fireEvent.click(screen.getByText('pick row 0'));
          expect(within(cardOf()).getByText('1 of 4 at this spot')).toBeInTheDocument();
          for (let step = 0; step < 4; step++) {
            expect(heading()).not.toBe('Next Door Cafe');
            fireEvent.click(next());
          }
        });

        it('shows no stepper for a stack that has only one place', async () => {
          stubData(withPlaces);
          render(<App />);
          await waitFor(() => expect(mapOf()).toHaveAttribute('data-place-rows', '2'));
          fireEvent.click(screen.getByText('pick place 0'));
          expect(heading()).toBe('Foreign Cinema');
          noStepper();
        });

        it('keeps only the rows of the chosen group in the stack: 1 of 2 for Food & Drink, and 1 of 4 again for All', async () => {
          stubData(withStacks);
          render(<App />);
          await pickRow(0);
          expect(within(cardOf()).getByText('1 of 4 at this spot')).toBeInTheDocument();
          fireEvent.click(chipNamed('Food & Drink'));
          expect(heading()).toBe('Alpha Cafe');
          expect(within(cardOf()).getByText('1 of 2 at this spot')).toBeInTheDocument();
          fireEvent.click(next());
          expect(heading()).toBe('Gamma Bar');
          expect(within(cardOf()).getByText('2 of 2 at this spot')).toBeInTheDocument();
          fireEvent.click(next());
          expect(heading()).toBe('Alpha Cafe');
          fireEvent.click(previous());
          expect(heading()).toBe('Gamma Bar');
          fireEvent.click(chipNamed('All'));
          expect(heading()).toBe('Gamma Bar');
          expect(within(cardOf()).getByText('3 of 4 at this spot')).toBeInTheDocument();
        });

        it('shows no stepper under a group that holds the place alone at its point', async () => {
          stubData(withStacks);
          render(<App />);
          await pickRow(1);
          fireEvent.click(chipNamed('Shopping'));
          expect(heading()).toBe('Beta Books');
          noStepper();
        });

        it('only ever steps through the rows of the chosen group, for a place picked under that group', async () => {
          stubData(withStacks);
          render(<App />);
          await waitFor(() => expect(mapOf()).toHaveAttribute('data-place-rows', String(stackRows.length)));
          fireEvent.click(chipNamed('Food & Drink'));
          fireEvent.click(screen.getByText('pick row 2'));
          const seen: (string | null)[] = [];
          for (let step = 0; step < 4; step++) {
            seen.push(heading());
            fireEvent.click(next());
          }
          expect(seen).toEqual(['Gamma Bar', 'Alpha Cafe', 'Gamma Bar', 'Alpha Cafe']);
        });

        it('closes the card when a group chip excludes the place that was stepped to, and leaves the stack behind', async () => {
          stubData(withStacks);
          render(<App />);
          await pickRow(0);
          fireEvent.click(next());
          expect(heading()).toBe('Beta Books');
          fireEvent.click(chipNamed('Food & Drink'));
          noCard();
          expect(mapOf()).toHaveAttribute('data-selected-place', '');
        });

        it('closes from the × button and from Escape after stepping, and the Places toggle closes it too', async () => {
          stubData(withStacks);
          render(<App />);
          await pickRow(0);
          fireEvent.click(next());
          fireEvent.click(within(cardOf()).getByRole('button', { name: 'Close' }));
          noCard();
          expect(mapOf()).toHaveAttribute('data-selected-place', '');
          fireEvent.click(screen.getByText('pick row 1'));
          fireEvent.click(next());
          fireEvent.keyDown(document, { key: 'Escape' });
          noCard();
          fireEvent.click(screen.getByText('pick row 2'));
          fireEvent.click(chipNamed('Places'));
          noCard();
        });

        it('selecting a building after stepping clears the place, and picking the spot again starts from the place that was clicked', async () => {
          stubData(withStacks);
          render(<App />);
          await pickRow(0);
          fireEvent.click(next());
          await pick('pick b1');
          noCard();
          expect(panelOf()).toBeInTheDocument();
          fireEvent.click(screen.getByText('pick row 2'));
          expect(heading()).toBe('Gamma Bar');
          expect(within(cardOf()).getByText('3 of 4 at this spot')).toBeInTheDocument();
          expect(screen.queryByRole('complementary', { name: 'Building details' })).not.toBeInTheDocument();
        });

        it('moves to the stack of another spot with a click on it, and steps through that one', async () => {
          stubData(withStacks);
          render(<App />);
          await pickRow(0);
          fireEvent.click(next());
          fireEvent.click(screen.getByText('pick row 4'));
          expect(heading()).toBe('Lone Park');
          noStepper();
          fireEvent.click(screen.getByText('pick row 3'));
          expect(within(cardOf()).getByText('4 of 4 at this spot')).toBeInTheDocument();
        });
      });
    });
  });

  describe('address search', () => {
    const getSearch = () => screen.getByRole('combobox', { name: 'Search address' });
    const typeInSearch = (text: string) => fireEvent.change(getSearch(), { target: { value: text } });

    it('fetches search.json on the first focus of the box, and not before', async () => {
      const { fetched } = stubData();
      render(<App />);
      await screen.findByRole('slider', { name: 'Year' });
      await settle();
      expect(fetched('search.json')).toBe(0);
      fireEvent.focus(getSearch());
      await waitFor(() => expect(fetched('search.json')).toBe(1));
      fireEvent.blur(getSearch());
      fireEvent.focus(getSearch());
      await settle();
      expect(fetched('search.json')).toBe(1);
    });

    it('finds a building by address, and choosing it makes it the selection and opens its panel', async () => {
      const { fetched } = stubData();
      render(<App />);
      await screen.findByRole('slider', { name: 'Year' });
      fireEvent.focus(getSearch());
      typeInSearch('2534 mis');
      const option = await screen.findByRole('option', { name: '2534 MISSION ST San Francisco CA 94110' });
      fireEvent.click(option);

      expect(screen.getByTestId('map')).toHaveAttribute('data-selected', 'b1');
      expect(screen.getByTestId('map')).toHaveAttribute('data-selected-nb', 'mission');
      expect(getSearch()).toHaveValue('2534 MISSION ST San Francisco CA 94110');
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
      expect(await within(panelOf()).findByText('Foreign Cinema')).toBeInTheDocument();
      expect(panelOf()).toHaveTextContent('2534 MISSION ST San Francisco CA 94110');
      expect(fetched('timelines/mission.json')).toBe(1);
      expect(screen.queryByTestId('map-hint')).not.toBeInTheDocument();
    });

    it('selects with the keyboard too, and a building of another neighborhood loads that neighborhood', async () => {
      const { fetched } = stubData();
      render(<App />);
      await screen.findByRole('slider', { name: 'Year' });
      fireEvent.focus(getSearch());
      typeInSearch('other');
      await screen.findByRole('option', { name: '1 OTHER ST San Francisco CA 94110' });
      fireEvent.keyDown(getSearch(), { key: 'ArrowDown' });
      fireEvent.keyDown(getSearch(), { key: 'Enter' });
      expect(screen.getByTestId('map')).toHaveAttribute('data-selected', 'b2');
      expect(await within(panelOf()).findByText('Corner Cafe')).toBeInTheDocument();
      expect(fetched('timelines/soma.json')).toBe(1);
      expect(fetched('timelines/mission.json')).toBe(0);
    });

    it('leaves the neighborhood picker alone when the building is outside the chosen neighborhood', async () => {
      stubData();
      render(<App />);
      await screen.findByRole('slider', { name: 'Year' });
      fireEvent.change(screen.getByRole('combobox', { name: 'Neighborhood' }), { target: { value: 'soma' } });
      const nonce = screen.getByTestId('map').getAttribute('data-focus-nonce');
      fireEvent.focus(getSearch());
      typeInSearch('2534');
      fireEvent.click(await screen.findByRole('option', { name: /2534 MISSION ST/ }));

      expect(screen.getByTestId('map')).toHaveAttribute('data-selected', 'b1');
      expect(screen.getByRole('combobox', { name: 'Neighborhood' })).toHaveValue('soma');
      expect(screen.getByText('South of Market, 2020: 0 registered, 0 closed')).toBeInTheDocument();
      expect(screen.getByTestId('map')).toHaveAttribute('data-focus-nonce', nonce);
    });

    it('says Search is unavailable. with a Retry that loads the index again', async () => {
      const { fetched } = stubData({ failures: { 'search.json': 1 } });
      render(<App />);
      await screen.findByRole('slider', { name: 'Year' });
      fireEvent.focus(getSearch());
      typeInSearch('mis');
      expect(await screen.findByText('Search is unavailable.')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(await screen.findByRole('option', { name: /2534 MISSION ST/ })).toBeInTheDocument();
      expect(fetched('search.json')).toBe(2);
    });

    it('empties the box when another building is picked on the map, or the panel is closed', async () => {
      stubData();
      render(<App />);
      await screen.findByRole('slider', { name: 'Year' });
      fireEvent.focus(getSearch());
      typeInSearch('2534 mis');
      fireEvent.click(await screen.findByRole('option', { name: '2534 MISSION ST San Francisco CA 94110' }));
      expect(getSearch()).toHaveValue('2534 MISSION ST San Francisco CA 94110');
      expect(screen.getByTestId('map')).toHaveAttribute('data-selected', 'b1');

      // The same building picked on the map: the box and the panel still agree.
      fireEvent.click(screen.getByText('pick b1'));
      expect(getSearch()).toHaveValue('2534 MISSION ST San Francisco CA 94110');
      // Another building: they would disagree.
      fireEvent.click(screen.getByText('pick b2'));
      expect(screen.getByTestId('map')).toHaveAttribute('data-selected', 'b2');
      expect(getSearch()).toHaveValue('');

      typeInSearch('2534 mis');
      fireEvent.click(await screen.findByRole('option', { name: '2534 MISSION ST San Francisco CA 94110' }));
      expect(getSearch()).toHaveValue('2534 MISSION ST San Francisco CA 94110');
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
      expect(getSearch()).toHaveValue('');
    });

    it('leaves what the user is typing alone when a building is picked on the map', async () => {
      stubData();
      render(<App />);
      await screen.findByRole('slider', { name: 'Year' });
      fireEvent.focus(getSearch());
      typeInSearch('2534 mis');
      await screen.findByRole('option', { name: /2534 MISSION ST/ });
      fireEvent.click(screen.getByText('pick b2'));
      expect(getSearch()).toHaveValue('2534 mis');
    });

    it('closes its open list on Escape before it closes the building panel', async () => {
      stubData();
      render(<App />);
      await pick('pick b1');
      fireEvent.focus(getSearch());
      typeInSearch('other');
      await screen.findByRole('option', { name: /1 OTHER ST/ });
      fireEvent.keyDown(getSearch(), { key: 'Escape' });
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
      expect(panelOf()).toBeInTheDocument();
      fireEvent.keyDown(getSearch(), { key: 'Escape' });
      expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    });
  });

  describe('top left column', () => {
    it('holds the search box, the neighborhood picker and the hint, in that order, in one container', async () => {
      stubData();
      const { container } = render(<App />);
      await screen.findByRole('slider', { name: 'Year' });
      const column = container.querySelector('.top-left');
      if (!column) throw new Error('no .top-left container');
      expect(Array.from(column.children).map((child) => child.className)).toEqual([
        'address-search',
        'neighborhood-picker',
        'map-hint',
      ]);
      expect(within(column as HTMLElement).getByRole('combobox', { name: 'Search address' })).toBeInTheDocument();
      expect(within(column as HTMLElement).getByRole('combobox', { name: 'Neighborhood' })).toBeInTheDocument();
      expect(within(column as HTMLElement).getByTestId('map-hint')).toHaveTextContent(
        'Click a building to see who was registered there.',
      );
    });

    it('keeps the title chip outside the column, before it', async () => {
      stubData();
      const { container } = render(<App />);
      await screen.findByRole('slider', { name: 'Year' });
      const column = container.querySelector('.top-left')!;
      const title = screen.getByRole('heading', { name: 'What Changed Here' });
      expect(column).not.toContainElement(title);
      expect(title.compareDocumentPosition(column) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('leaves the search box and the picker in the column when the hint goes away', async () => {
      stubData();
      const { container } = render(<App />);
      await pick('pick b1');
      const column = container.querySelector('.top-left')!;
      expect(Array.from(column.children).map((child) => child.className)).toEqual(['address-search', 'neighborhood-picker']);
    });
  });

  describe('credits', () => {
    const LINE = '© Overture Maps Foundation · © OpenStreetMap contributors · DataSF';
    const aboutButton = () => screen.getByRole('button', { name: 'About this data' });

    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it('shows the credits line on the first screen, with no click and no building picked', async () => {
      stubData();
      render(<App />);
      await screen.findByRole('slider', { name: 'Year' });
      const line = screen.getByRole('link', { name: '© Overture Maps Foundation' }).closest('p');
      expect(line?.textContent).toBe(LINE);
      expect(screen.getByRole('link', { name: '© OpenStreetMap contributors' })).toBeVisible();
      expect(screen.getByRole('link', { name: 'DataSF' })).toBeVisible();
      expect(aboutButton()).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByRole('region', { name: 'About this data' })).not.toBeInTheDocument();
    });

    it('is not on the loading screen or the error screen, only on the map', async () => {
      stubData({ failures: { 'neighborhoods.json': Infinity } });
      render(<App />);
      expect(screen.queryByRole('link', { name: 'DataSF' })).not.toBeInTheDocument();
      await screen.findByRole('alert');
      expect(screen.queryByRole('link', { name: 'DataSF' })).not.toBeInTheDocument();
    });

    it('comes once, after the legend and outside the slider panel', async () => {
      stubData();
      const { container } = render(<App />);
      await screen.findByRole('slider', { name: 'Year' });
      expect(screen.getAllByRole('button', { name: 'About this data' })).toHaveLength(1);
      const credits = aboutButton().closest('.credits');
      if (!credits) throw new Error('no .credits container');
      const legend = container.querySelector('.legend')!;
      const bar = container.querySelector('.bottom-bar')!;
      expect(legend.compareDocumentPosition(credits) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(bar).not.toContainElement(credits as HTMLElement);
      expect(credits.parentElement).toBe(container.querySelector('.app'));
    });

    it('says the dates of the bundle in its card', async () => {
      stubData();
      render(<App />);
      await screen.findByRole('slider', { name: 'Year' });
      fireEvent.click(aboutButton());
      const card = screen.getByRole('region', { name: 'About this data' });
      expect(card).toHaveTextContent('Registered Business Locations (public domain), as of 2026-12-14.');
      expect(card).toHaveTextContent('Overture Maps Foundation, release 2026-11-18.0.');
    });

    it('links the bridge file from under the base path of the site', async () => {
      vi.stubEnv('BASE_URL', '/atlas/');
      stubData();
      render(<App />);
      await screen.findByRole('slider', { name: 'Year' });
      fireEvent.click(aboutButton());
      const link = screen.getByRole('link', { name: 'Download the bridge file (CSV)' });
      expect(link).toHaveAttribute('href', '/atlas/data/bridge.csv');
      expect(link).toHaveAttribute('download');
    });

    it('closes before the building panel does on Escape: the first Escape shuts the card, the second the panel', async () => {
      stubData();
      render(<App />);
      await pick('pick b1');
      fireEvent.click(aboutButton());
      expect(screen.getByRole('region', { name: 'About this data' })).toBeInTheDocument();
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('region', { name: 'About this data' })).not.toBeInTheDocument();
      expect(panelOf()).toBeInTheDocument();
      expect(aboutButton()).toHaveFocus();
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    });

    it('does not shut the building panel when it closes on a press outside, and leaves a click on the map to the map', async () => {
      stubData();
      render(<App />);
      await pick('pick b1');
      fireEvent.click(aboutButton());
      fireEvent.pointerDown(screen.getByText('pick b2'));
      expect(screen.queryByRole('region', { name: 'About this data' })).not.toBeInTheDocument();
      expect(panelOf()).toBeInTheDocument();
      fireEvent.click(screen.getByText('pick b2'));
      expect(screen.getByTestId('map')).toHaveAttribute('data-selected', 'b2');
    });
  });
});
