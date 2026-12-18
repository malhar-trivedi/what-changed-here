import { BundleLoadError, loadBundle, loadMeta, loadNeighborhoods, loadPlaces, loadSearchIndex, loadTimelines } from './load';
import type { Meta, Neighborhood, PlacesInfo, Tenant } from './types';

const meta: Meta = {
  area: 'san-francisco',
  registry_as_of: '2026-12-14',
  overture_release: '2026-11-18.0',
  first_year: 2014,
  last_year: 2026,
  building_count: 1,
  tenant_count: 1,
  bbox: [-122.514, 37.708, -122.357, 37.833],
  tiles: { file: 'buildings.pmtiles', layer: 'buildings', minzoom: 11, maxzoom: 16 },
  neighborhood_count: 1,
};

const neighborhoods: Neighborhood[] = [
  {
    slug: 'mission',
    name: 'Mission',
    bbox: [-122.43, 37.74, -122.4, 37.77],
    buildings: 1,
    tenants: 1,
    years: [{ year: 2014, arrivals: 0, departures: 0, storefront_arrivals: 0, storefront_departures: 0 }],
  },
];

const tenant: Tenant = {
  name: 'Foreign Cinema',
  address: '2534 MISSION ST San Francisco CA 94110',
  start: 1998,
  end: null,
  status: 'open',
  category: 'restaurant',
  type: 'Restaurant',
  place: null,
};

const timelines = { b1: [tenant] };

function respond(body: unknown, init: { status?: number } = {}): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status: init.status ?? 200,
  });
}

function stubFetch(handler: (url: string) => Response | Promise<Response>) {
  const fetchMock = vi.fn((url: string) => Promise.resolve(handler(url)));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('loadMeta', () => {
  it('loads meta.json from the data folder under the base url', async () => {
    const fetchMock = stubFetch(() => respond(meta));
    await expect(loadMeta()).resolves.toEqual(meta);
    expect(fetchMock).toHaveBeenCalledWith(`${import.meta.env.BASE_URL}data/meta.json`);
  });

  it('follows the configured base url', async () => {
    vi.stubEnv('BASE_URL', '/changed/');
    const fetchMock = stubFetch(() => respond(meta));
    await loadMeta();
    expect(fetchMock).toHaveBeenCalledWith('/changed/data/meta.json');
  });

  it('reports an HTTP error with the file name', async () => {
    stubFetch(() => respond('nope', { status: 404 }));
    const error = await loadMeta().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BundleLoadError);
    expect((error as BundleLoadError).file).toBe('meta.json');
    expect((error as BundleLoadError).message).toContain('meta.json');
    expect((error as BundleLoadError).message).toContain('404');
  });

  it('reports a network failure with the file name', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(loadMeta()).rejects.toMatchObject({ file: 'meta.json' });
  });

  it('reports a response that is not JSON', async () => {
    stubFetch(() => respond('<!doctype html>'));
    await expect(loadMeta()).rejects.toMatchObject({ file: 'meta.json' });
  });

  it('reports a file with the wrong shape', async () => {
    const { last_year: _omitted, ...incomplete } = meta;
    stubFetch(() => respond(incomplete));
    await expect(loadMeta()).rejects.toMatchObject({ file: 'meta.json' });
  });
});

describe('loadNeighborhoods', () => {
  it('loads neighborhoods.json', async () => {
    const fetchMock = stubFetch(() => respond(neighborhoods));
    await expect(loadNeighborhoods()).resolves.toEqual(neighborhoods);
    expect(fetchMock).toHaveBeenCalledWith(`${import.meta.env.BASE_URL}data/neighborhoods.json`);
  });

  it('follows the configured base url', async () => {
    vi.stubEnv('BASE_URL', '/changed/');
    const fetchMock = stubFetch(() => respond(neighborhoods));
    await loadNeighborhoods();
    expect(fetchMock).toHaveBeenCalledWith('/changed/data/neighborhoods.json');
  });

  it('reports an HTTP error with the file name', async () => {
    stubFetch(() => respond('', { status: 500 }));
    await expect(loadNeighborhoods()).rejects.toMatchObject({ file: 'neighborhoods.json' });
  });

  it('reports an object instead of a list', async () => {
    stubFetch(() => respond({ mission: neighborhoods[0] }));
    await expect(loadNeighborhoods()).rejects.toMatchObject({ file: 'neighborhoods.json' });
  });

  it('reports a year row that is missing', async () => {
    const [mission] = neighborhoods;
    const gap = [{ ...mission!, years: [mission!.years[0]!, { ...mission!.years[0]!, year: 2016 }] }];
    stubFetch(() => respond(gap));
    await expect(loadNeighborhoods()).rejects.toMatchObject({ file: 'neighborhoods.json' });
  });
});

describe('loadTimelines', () => {
  it('loads the timelines of one neighborhood from data/timelines/<slug>.json', async () => {
    const fetchMock = stubFetch(() => respond(timelines));
    await expect(loadTimelines('mission')).resolves.toEqual(timelines);
    expect(fetchMock).toHaveBeenCalledWith(`${import.meta.env.BASE_URL}data/timelines/mission.json`);
  });

  it('names the neighborhood file in the error', async () => {
    stubFetch(() => respond('', { status: 503 }));
    const error = await loadTimelines('soma').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BundleLoadError);
    expect((error as BundleLoadError).file).toBe('timelines/soma.json');
    expect((error as BundleLoadError).message).toContain('timelines/soma.json');
  });

  it('reports an array instead of an object', async () => {
    stubFetch(() => respond([tenant]));
    await expect(loadTimelines('mission')).rejects.toMatchObject({ file: 'timelines/mission.json' });
  });

  it('reports a tenant with an unknown status', async () => {
    stubFetch(() => respond({ b1: [{ ...tenant, status: 'gone' }] }));
    await expect(loadTimelines('mission')).rejects.toMatchObject({ file: 'timelines/mission.json' });
  });

  it('accepts a tenant whose type is null', async () => {
    stubFetch(() => respond({ b1: [{ ...tenant, type: null }] }));
    await expect(loadTimelines('mission')).resolves.toEqual({ b1: [{ ...tenant, type: null }] });
  });

  it('reports a tenant without a type key', async () => {
    const { type: _type, ...withoutType } = tenant;
    stubFetch(() => respond({ b1: [withoutType] }));
    await expect(loadTimelines('mission')).rejects.toMatchObject({ file: 'timelines/mission.json' });
  });

  it('reports a tenant whose type is not a string', async () => {
    stubFetch(() => respond({ b1: [{ ...tenant, type: 7 }] }));
    await expect(loadTimelines('mission')).rejects.toMatchObject({ file: 'timelines/mission.json' });
  });
});

describe('loadSearchIndex', () => {
  const rows = [['2534 MISSION ST San Francisco CA 94110', 'b1', 'mission', -122.4192, 37.7568]];

  it('loads data/search.json', async () => {
    const fetchMock = stubFetch(() => respond(rows));
    await expect(loadSearchIndex()).resolves.toEqual(rows);
    expect(fetchMock).toHaveBeenCalledWith(`${import.meta.env.BASE_URL}data/search.json`);
  });

  it('follows the configured base url', async () => {
    vi.stubEnv('BASE_URL', '/changed/');
    const fetchMock = stubFetch(() => respond(rows));
    await loadSearchIndex();
    expect(fetchMock).toHaveBeenCalledWith('/changed/data/search.json');
  });

  it('names search.json in an HTTP error and in a format error', async () => {
    stubFetch(() => respond('', { status: 500 }));
    await expect(loadSearchIndex()).rejects.toMatchObject({ file: 'search.json', message: expect.stringContaining('HTTP 500') });
    stubFetch(() => respond([['only a label']]));
    await expect(loadSearchIndex()).rejects.toMatchObject({ file: 'search.json' });
  });
});

describe('loadPlaces', () => {
  const info: PlacesInfo = {
    file: 'places.json',
    count: 1,
    min_confidence: 0.6,
    groups: ['Food & Drink', 'Shopping', 'Arts & Sights', 'Parks & Recreation', 'Everything else'],
  };
  const rows = [[-122.4192, 37.7568, 0, 'Foreign Cinema', 'Restaurant', '2534 Mission St, San Francisco', '+14156247559', 'https://x.com']];

  it('loads the file meta.places names, from the data folder', async () => {
    const fetchMock = stubFetch(() => respond(rows));
    await expect(loadPlaces(info)).resolves.toEqual(rows);
    expect(fetchMock).toHaveBeenCalledWith(`${import.meta.env.BASE_URL}data/places.json`);
  });

  it('asks for whatever file name meta.places gives', async () => {
    const fetchMock = stubFetch(() => respond(rows));
    await loadPlaces({ ...info, file: 'places-2026.json' });
    expect(fetchMock).toHaveBeenCalledWith(`${import.meta.env.BASE_URL}data/places-2026.json`);
  });

  it('follows the configured base url', async () => {
    vi.stubEnv('BASE_URL', '/changed/');
    const fetchMock = stubFetch(() => respond(rows));
    await loadPlaces(info);
    expect(fetchMock).toHaveBeenCalledWith('/changed/data/places.json');
  });

  it('accepts an empty list of places', async () => {
    stubFetch(() => respond([]));
    await expect(loadPlaces(info)).resolves.toEqual([]);
  });

  it('names the file in a failed request, an HTTP error, a body that is not JSON and a format error', async () => {
    stubFetch(() => Promise.reject(new TypeError('offline')));
    await expect(loadPlaces(info)).rejects.toBeInstanceOf(BundleLoadError);
    await expect(loadPlaces(info)).rejects.toMatchObject({ file: 'places.json', message: expect.stringContaining('the request failed') });
    stubFetch(() => respond('', { status: 500 }));
    await expect(loadPlaces(info)).rejects.toMatchObject({ file: 'places.json', message: expect.stringContaining('HTTP 500') });
    stubFetch(() => respond('<html>'));
    await expect(loadPlaces(info)).rejects.toMatchObject({ file: 'places.json', message: expect.stringContaining('not valid JSON') });
    stubFetch(() => respond([['only a name']]));
    await expect(loadPlaces(info)).rejects.toMatchObject({ file: 'places.json', message: expect.stringContaining('expected format') });
  });
});

describe('loadBundle', () => {
  const routes: Record<string, unknown> = {
    'meta.json': meta,
    'neighborhoods.json': neighborhoods,
  };
  const serve = (url: string) => respond(routes[url.split('/').pop() ?? '']);

  it('loads meta.json, then neighborhoods.json, and nothing else', async () => {
    const fetchMock = stubFetch(serve);
    await expect(loadBundle()).resolves.toEqual({ meta, neighborhoods });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      `${import.meta.env.BASE_URL}data/meta.json`,
      `${import.meta.env.BASE_URL}data/neighborhoods.json`,
    ]);
  });

  it('follows the configured base url for both files', async () => {
    vi.stubEnv('BASE_URL', '/changed/');
    const fetchMock = stubFetch(serve);
    await loadBundle();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/changed/data/meta.json', '/changed/data/neighborhoods.json']);
  });

  it('names the file that failed', async () => {
    stubFetch((url) => (url.endsWith('neighborhoods.json') ? respond('', { status: 404 }) : serve(url)));
    await expect(loadBundle()).rejects.toMatchObject({ file: 'neighborhoods.json' });
  });

  it('does not fetch neighborhoods.json when meta.json fails', async () => {
    const fetchMock = stubFetch(() => respond('', { status: 404 }));
    await expect(loadBundle()).rejects.toMatchObject({ file: 'meta.json' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
