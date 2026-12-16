import { act, renderHook } from '@testing-library/react';
import type { SearchRow } from '../lib/search';
import { useSearchIndex } from './useSearchIndex';

const rows: SearchRow[] = [
  ['2534 Mission St', 'b1', 'mission', -122.4192, 37.7568],
  ['3150 18th St', 'b2', 'mission', -122.4141, 37.7623],
];

type Pending = { url: string; respond: (response: Response) => void; reject: () => void };

/** A fetch whose answers the test releases by hand. */
function stubDeferredFetch() {
  const pending: Pending[] = [];
  const fetchMock = vi.fn(
    (url: string) =>
      new Promise<Response>((resolve, reject) => {
        pending.push({ url, respond: resolve, reject: () => reject(new TypeError('offline')) });
      }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, pending };
}

const json = (body: unknown) => new Response(JSON.stringify(body));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('useSearchIndex', () => {
  it('is idle and fetches nothing until load() is called', () => {
    const { fetchMock } = stubDeferredFetch();
    const { result } = renderHook(() => useSearchIndex());
    expect(result.current).toMatchObject({ status: 'idle', index: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fetches data/search.json on load(), then is ready with the rows', async () => {
    const { fetchMock, pending } = stubDeferredFetch();
    const { result } = renderHook(() => useSearchIndex());
    act(() => result.current.load());
    expect(result.current).toMatchObject({ status: 'loading', index: null });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(`${import.meta.env.BASE_URL}data/search.json`);
    await act(async () => pending[0]!.respond(json(rows)));
    expect(result.current).toMatchObject({ status: 'ready', index: rows });
  });

  it('respects the base URL the app is served under', async () => {
    vi.stubEnv('BASE_URL', '/what-changed/');
    const { fetchMock } = stubDeferredFetch();
    const { result } = renderHook(() => useSearchIndex());
    act(() => result.current.load());
    expect(fetchMock).toHaveBeenCalledWith('/what-changed/data/search.json');
  });

  it('does not fetch again when load() is called again while loading, or after it is ready', async () => {
    const { fetchMock, pending } = stubDeferredFetch();
    const { result } = renderHook(() => useSearchIndex());
    act(() => result.current.load());
    act(() => result.current.load());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => pending[0]!.respond(json(rows)));
    act(() => result.current.load());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe('ready');
  });

  it('keeps load() and retry() the same functions from one render to the next', async () => {
    const { pending } = stubDeferredFetch();
    const { result, rerender } = renderHook(() => useSearchIndex());
    const { load, retry } = result.current;
    act(() => result.current.load());
    await act(async () => pending[0]!.respond(json(rows)));
    rerender();
    expect(result.current.load).toBe(load);
    expect(result.current.retry).toBe(retry);
  });

  it('is in error when the request fails, and retry() asks again', async () => {
    const { fetchMock, pending } = stubDeferredFetch();
    const { result } = renderHook(() => useSearchIndex());
    act(() => result.current.load());
    await act(async () => pending[0]!.reject());
    expect(result.current).toMatchObject({ status: 'error', index: null });

    act(() => result.current.retry());
    expect(result.current).toMatchObject({ status: 'loading', index: null });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await act(async () => pending[1]!.respond(json(rows)));
    expect(result.current).toMatchObject({ status: 'ready', index: rows });
  });

  it.each([
    ['an HTTP error', () => new Response('', { status: 404 })],
    ['a body that is not JSON', () => new Response('<html>')],
    ['JSON that is not a list', () => json({ rows: [] })],
    ['a row of the wrong shape', () => json([rows[0], ['only a label']])],
    ['a row whose center is not a number', () => json([['1 A St', 'b', 'mission', '-122.4', 37.7]])],
  ])('is in error on %s', async (_what, answer) => {
    const { pending } = stubDeferredFetch();
    const { result } = renderHook(() => useSearchIndex());
    act(() => result.current.load());
    await act(async () => pending[0]!.respond(answer()));
    expect(result.current).toMatchObject({ status: 'error', index: null });
  });

  it('accepts an empty list: a city with no addresses is a working, empty index', async () => {
    const { pending } = stubDeferredFetch();
    const { result } = renderHook(() => useSearchIndex());
    act(() => result.current.load());
    await act(async () => pending[0]!.respond(json([])));
    expect(result.current).toMatchObject({ status: 'ready', index: [] });
  });

  it('does nothing on retry() unless the last attempt failed', async () => {
    const { fetchMock, pending } = stubDeferredFetch();
    const { result } = renderHook(() => useSearchIndex());
    act(() => result.current.retry());
    expect(fetchMock).not.toHaveBeenCalled();
    act(() => result.current.load());
    act(() => result.current.retry());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => pending[0]!.respond(json(rows)));
    act(() => result.current.retry());
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not fetch a second time for load() after a failure; only retry() asks again', async () => {
    const { fetchMock, pending } = stubDeferredFetch();
    const { result } = renderHook(() => useSearchIndex());
    act(() => result.current.load());
    await act(async () => pending[0]!.reject());
    act(() => result.current.load());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe('error');
  });
});
