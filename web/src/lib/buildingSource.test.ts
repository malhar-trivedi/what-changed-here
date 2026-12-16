import type { Meta } from '../data/types';

const mocks = vi.hoisted(() => ({ addProtocol: vi.fn() }));

vi.mock('maplibre-gl', () => ({ addProtocol: mocks.addProtocol }));

const meta: Meta = {
  area: 'san-francisco',
  registry_as_of: '2026-12-14',
  overture_release: '2026-11-18.0',
  first_year: 2014,
  last_year: 2026,
  building_count: 177000,
  tenant_count: 290000,
  bbox: [-122.514, 37.708, -122.357, 37.833],
  tiles: { file: 'buildings.pmtiles', layer: 'buildings', minzoom: 12, maxzoom: 16 },
  neighborhood_count: 41,
};

beforeEach(() => {
  mocks.addProtocol.mockClear();
  // The module remembers that it registered the protocol; every test starts from a page that has not.
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const load = () => import('./buildingSource');

describe('registerPmtilesProtocol', () => {
  it('registers the pmtiles protocol with MapLibre', async () => {
    const { registerPmtilesProtocol } = await load();
    registerPmtilesProtocol();
    expect(mocks.addProtocol).toHaveBeenCalledWith('pmtiles', expect.any(Function));
  });

  it('registers it exactly once, however often it is called', async () => {
    const { registerPmtilesProtocol } = await load();
    registerPmtilesProtocol();
    registerPmtilesProtocol();
    registerPmtilesProtocol();
    expect(mocks.addProtocol).toHaveBeenCalledTimes(1);
  });
});

describe('buildingSourceSpec', () => {
  it('is a vector source over the pmtiles file, with an absolute url', async () => {
    const { buildingSourceSpec } = await load();
    expect(buildingSourceSpec(meta)).toEqual({
      type: 'vector',
      url: `pmtiles://${window.location.origin}/data/buildings.pmtiles`,
      minzoom: 12,
      maxzoom: 16,
    });
  });

  it('makes the url absolute against the page, since a relative one is not tried', async () => {
    const { buildingSourceSpec } = await load();
    expect(buildingSourceSpec(meta).url).toMatch(/^pmtiles:\/\/https?:\/\//);
  });

  it('follows the configured base url and the file name in meta.json', async () => {
    vi.stubEnv('BASE_URL', '/atlas/');
    const { buildingSourceSpec } = await load();
    const spec = buildingSourceSpec({ ...meta, tiles: { ...meta.tiles, file: 'sf.pmtiles' } });
    expect(spec.url).toBe(`pmtiles://${window.location.origin}/atlas/data/sf.pmtiles`);
  });

  it('takes the zoom range from meta.json', async () => {
    const { buildingSourceSpec } = await load();
    const spec = buildingSourceSpec({ ...meta, tiles: { ...meta.tiles, minzoom: 10, maxzoom: 15 } });
    expect(spec).toMatchObject({ minzoom: 10, maxzoom: 15 });
  });
});
