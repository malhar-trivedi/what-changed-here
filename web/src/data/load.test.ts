import { BundleLoadError, loadBuildings, loadBundle, loadMeta, loadTimelines } from './load';
import type { Meta, Tenant } from './types';

const meta: Meta = {
  area: 'mission',
  registry_as_of: '2026-12-14',
  overture_release: '2026-11-18.0',
  first_year: 2014,
  last_year: 2026,
  building_count: 1,
  tenant_count: 1,
};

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

const buildings = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { id: 'b1', n: 1, y2014: 0 },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-122.41, 37.76],
            [-122.409, 37.76],
            [-122.409, 37.761],
            [-122.41, 37.76],
          ],
        ],
      },
    },
  ],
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

describe('loadBuildings', () => {
  it('loads buildings.geojson', async () => {
    const fetchMock = stubFetch(() => respond(buildings));
    await expect(loadBuildings()).resolves.toEqual(buildings);
    expect(fetchMock).toHaveBeenCalledWith(`${import.meta.env.BASE_URL}data/buildings.geojson`);
  });

  it('reports an HTTP error with the file name', async () => {
    stubFetch(() => respond('', { status: 500 }));
    await expect(loadBuildings()).rejects.toMatchObject({ file: 'buildings.geojson' });
  });

  it('reports something that is not a FeatureCollection', async () => {
    stubFetch(() => respond({ type: 'Feature' }));
    await expect(loadBuildings()).rejects.toMatchObject({ file: 'buildings.geojson' });
  });

  it('reports a feature without a string id', async () => {
    const bad = { ...buildings, features: [{ ...buildings.features[0], properties: { n: 1 } }] };
    stubFetch(() => respond(bad));
    await expect(loadBuildings()).rejects.toMatchObject({ file: 'buildings.geojson' });
  });
});

describe('loadTimelines', () => {
  it('loads timelines.json', async () => {
    const fetchMock = stubFetch(() => respond(timelines));
    await expect(loadTimelines()).resolves.toEqual(timelines);
    expect(fetchMock).toHaveBeenCalledWith(`${import.meta.env.BASE_URL}data/timelines.json`);
  });

  it('reports an HTTP error with the file name', async () => {
    stubFetch(() => respond('', { status: 503 }));
    await expect(loadTimelines()).rejects.toMatchObject({ file: 'timelines.json' });
  });

  it('reports an array instead of an object', async () => {
    stubFetch(() => respond([tenant]));
    await expect(loadTimelines()).rejects.toMatchObject({ file: 'timelines.json' });
  });

  it('reports a tenant with an unknown status', async () => {
    stubFetch(() => respond({ b1: [{ ...tenant, status: 'gone' }] }));
    await expect(loadTimelines()).rejects.toMatchObject({ file: 'timelines.json' });
  });

  it('accepts a tenant whose type is null', async () => {
    stubFetch(() => respond({ b1: [{ ...tenant, type: null }] }));
    await expect(loadTimelines()).resolves.toEqual({ b1: [{ ...tenant, type: null }] });
  });

  it('reports a tenant without a type key', async () => {
    const { type: _type, ...withoutType } = tenant;
    stubFetch(() => respond({ b1: [withoutType] }));
    await expect(loadTimelines()).rejects.toMatchObject({ file: 'timelines.json' });
  });

  it('reports a tenant whose type is not a string', async () => {
    stubFetch(() => respond({ b1: [{ ...tenant, type: 7 }] }));
    await expect(loadTimelines()).rejects.toMatchObject({ file: 'timelines.json' });
  });
});

describe('loadBundle', () => {
  const routes: Record<string, unknown> = {
    'meta.json': meta,
    'buildings.geojson': buildings,
    'timelines.json': timelines,
  };

  it('loads the three files', async () => {
    stubFetch((url) => respond(routes[url.split('/').pop() ?? '']));
    await expect(loadBundle()).resolves.toEqual({ meta, buildings, timelines });
  });

  it('names the file that failed', async () => {
    stubFetch((url) =>
      url.endsWith('timelines.json') ? respond('', { status: 404 }) : respond(routes[url.split('/').pop() ?? '']),
    );
    await expect(loadBundle()).rejects.toMatchObject({ file: 'timelines.json' });
  });

  it('does not fetch the other files when meta.json fails', async () => {
    const fetchMock = stubFetch(() => respond('', { status: 404 }));
    await expect(loadBundle()).rejects.toMatchObject({ file: 'meta.json' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
