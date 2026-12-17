import { act, renderHook } from '@testing-library/react';
import type { PlaceRow } from '../lib/places';
import type { PlacesInfo } from './types';
import { usePlaces } from './usePlaces';

const info: PlacesInfo = {
  file: 'places.json',
  count: 2,
  min_confidence: 0.6,
  groups: ['Food & Drink', 'Shopping', 'Arts & Sights', 'Parks & Recreation', 'Everything else'],
};

const rows: PlaceRow[] = [
  [-122.4192, 37.7568, 0, 'Foreign Cinema', 'Restaurant', '2534 Mission St, San Francisco', '+14156247559', 'https://x.com'],
  [-122.4141, 37.7623, 3, 'Dolores Park', null, null, null, null],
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

type HookProps = { info: PlacesInfo | undefined; wanted: boolean };
const render = (initialProps: HookProps) => renderHook(({ info, wanted }: HookProps) => usePlaces(info, wanted), { initialProps });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('usePlaces', () => {
  it('is idle and fetches nothing until the places are wanted', () => {
    const { fetchMock } = stubDeferredFetch();
    const { result } = render({ info, wanted: false });
    expect(result.current).toMatchObject({ status: 'idle', rows: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fetches nothing without places info, however much they are wanted: an old bundle has no places', () => {
    const { fetchMock } = stubDeferredFetch();
    const { result } = render({ info: undefined, wanted: true });
    expect(result.current).toMatchObject({ status: 'idle', rows: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fetches the file the info names as soon as they are wanted, then is ready with the rows', async () => {
    const { fetchMock, pending } = stubDeferredFetch();
    const { result } = render({ info, wanted: true });
    expect(result.current).toMatchObject({ status: 'loading', rows: null });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(`${import.meta.env.BASE_URL}data/places.json`);
    await act(async () => pending[0]!.respond(json(rows)));
    expect(result.current).toMatchObject({ status: 'ready', rows });
  });

  it('respects the base url the app is served under', () => {
    vi.stubEnv('BASE_URL', '/what-changed/');
    const { fetchMock } = stubDeferredFetch();
    render({ info, wanted: true });
    expect(fetchMock).toHaveBeenCalledWith('/what-changed/data/places.json');
  });

  it('starts loading when the places become wanted later, and when the info arrives later', () => {
    const { fetchMock } = stubDeferredFetch();
    const { result, rerender } = render({ info, wanted: false });
    rerender({ info, wanted: true });
    expect(result.current.status).toBe('loading');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const second = stubDeferredFetch();
    const late = render({ info: undefined, wanted: true });
    expect(second.fetchMock).not.toHaveBeenCalled();
    late.rerender({ info, wanted: true });
    expect(late.result.current.status).toBe('loading');
    expect(second.fetchMock).toHaveBeenCalledTimes(1);
  });

  it('requests once when wanted turns true twice, while loading and after it is ready', async () => {
    const { fetchMock, pending } = stubDeferredFetch();
    const { result, rerender } = render({ info, wanted: true });
    rerender({ info, wanted: false });
    rerender({ info, wanted: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => pending[0]!.respond(json(rows)));
    rerender({ info, wanted: false });
    rerender({ info, wanted: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current).toMatchObject({ status: 'ready', rows });
  });

  it('keeps the rows while the places are switched off, so switching them on again costs nothing', async () => {
    const { pending } = stubDeferredFetch();
    const { result, rerender } = render({ info, wanted: true });
    await act(async () => pending[0]!.respond(json(rows)));
    rerender({ info, wanted: false });
    expect(result.current).toMatchObject({ status: 'ready', rows });
  });

  it('still takes the answer of a request that was started before the places were switched off', async () => {
    const { pending } = stubDeferredFetch();
    const { result, rerender } = render({ info, wanted: true });
    rerender({ info, wanted: false });
    await act(async () => pending[0]!.respond(json(rows)));
    expect(result.current).toMatchObject({ status: 'ready', rows });
  });

  it('is in error when the request fails, and retry() asks again; the failure is not kept', async () => {
    const { fetchMock, pending } = stubDeferredFetch();
    const { result } = render({ info, wanted: true });
    await act(async () => pending[0]!.reject());
    expect(result.current).toMatchObject({ status: 'error', rows: null });

    act(() => result.current.retry());
    expect(result.current).toMatchObject({ status: 'loading', rows: null });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await act(async () => pending[1]!.respond(json(rows)));
    expect(result.current).toMatchObject({ status: 'ready', rows });
  });

  it('can fail again after a retry, and be retried again', async () => {
    const { fetchMock, pending } = stubDeferredFetch();
    const { result } = render({ info, wanted: true });
    await act(async () => pending[0]!.reject());
    act(() => result.current.retry());
    await act(async () => pending[1]!.respond(new Response('', { status: 503 })));
    expect(result.current.status).toBe('error');
    act(() => result.current.retry());
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('does not ask again just because the places are wanted again after a failure; only retry() does', async () => {
    const { fetchMock, pending } = stubDeferredFetch();
    const { result, rerender } = render({ info, wanted: true });
    await act(async () => pending[0]!.reject());
    rerender({ info, wanted: false });
    rerender({ info, wanted: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe('error');
  });

  it.each([
    ['an HTTP error', () => new Response('', { status: 404 })],
    ['a body that is not JSON', () => new Response('<html>')],
    ['JSON that is not a list', () => json({ rows: [] })],
    ['a row of the wrong shape', () => json([rows[0], ['only a name']])],
    ['a group outside 0 to 4', () => json([[-122.4, 37.7, 5, 'A', null, null, null, null]])],
  ])('is in error on %s', async (_what, answer) => {
    const { pending } = stubDeferredFetch();
    const { result } = render({ info, wanted: true });
    await act(async () => pending[0]!.respond(answer()));
    expect(result.current).toMatchObject({ status: 'error', rows: null });
  });

  it('accepts an empty list: an area with no places is a working, empty layer', async () => {
    const { pending } = stubDeferredFetch();
    const { result } = render({ info, wanted: true });
    await act(async () => pending[0]!.respond(json([])));
    expect(result.current).toMatchObject({ status: 'ready', rows: [] });
  });

  it('does nothing on retry() unless the last attempt failed', async () => {
    const { fetchMock, pending } = stubDeferredFetch();
    const { result } = render({ info, wanted: false });
    act(() => result.current.retry());
    expect(fetchMock).not.toHaveBeenCalled();
    const loading = render({ info, wanted: true });
    act(() => loading.result.current.retry());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => pending[0]!.respond(json(rows)));
    act(() => loading.result.current.retry());
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps retry() the same function from one render to the next', async () => {
    const { pending } = stubDeferredFetch();
    const { result, rerender } = render({ info, wanted: true });
    const { retry } = result.current;
    await act(async () => pending[0]!.respond(json(rows)));
    rerender({ info, wanted: true });
    expect(result.current.retry).toBe(retry);
  });

  it('ignores an answer that arrives after unmount', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { pending } = stubDeferredFetch();
    const { result, unmount } = render({ info, wanted: true });
    unmount();
    await act(async () => pending[0]!.respond(json(rows)));
    expect(result.current).toMatchObject({ status: 'loading', rows: null });
    expect(consoleError).not.toHaveBeenCalled();
  });

  it('ignores a failure that arrives after unmount', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { pending } = stubDeferredFetch();
    const { unmount } = render({ info, wanted: true });
    unmount();
    await act(async () => pending[0]!.reject());
    expect(consoleError).not.toHaveBeenCalled();
  });
});
