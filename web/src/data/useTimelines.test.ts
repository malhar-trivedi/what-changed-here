import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, startTransition } from 'react';
import { createRoot } from 'react-dom/client';
import type { Tenant, Timelines } from './types';
import { clearTimelinesCache, useTimelines } from './useTimelines';

// The hook keeps a cache for the whole page, so every test starts from an empty one.
beforeEach(clearTimelinesCache);

const tenant = (name: string): Tenant => ({
  name,
  address: '1 A ST San Francisco CA 94110',
  start: 2016,
  end: null,
  status: 'open',
  category: null,
  type: null,
  place: null,
});
const timelinesOf = (name: string): Timelines => ({ [`building-of-${name}`]: [tenant(name)] });

type Pending = { url: string; resolve: (body: unknown) => void; fail: (status?: number) => void };

/** A fetch whose responses the test releases by hand, so it controls the order they arrive in. */
function stubDeferredFetch() {
  const pending: Pending[] = [];
  const fetchMock = vi.fn(
    (url: string) =>
      new Promise<Response>((resolve) => {
        pending.push({
          url,
          resolve: (body) => resolve(new Response(JSON.stringify(body))),
          fail: (status = 500) => resolve(new Response('', { status })),
        });
      }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, pending };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const urlOf = (slug: string) => `${import.meta.env.BASE_URL}data/timelines/${slug}.json`;

describe('useTimelines', () => {
  it('is idle for no neighborhood, and fetches nothing', () => {
    const { fetchMock } = stubDeferredFetch();
    const { result } = renderHook(() => useTimelines(null));
    expect(result.current).toMatchObject({ status: 'idle', timelines: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('loads data/timelines/<slug>.json, then is ready with the timelines', async () => {
    const { fetchMock, pending } = stubDeferredFetch();
    const { result } = renderHook(() => useTimelines('load-one'));
    expect(result.current).toMatchObject({ status: 'loading', timelines: null });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(urlOf('load-one'));
    await act(async () => pending[0]!.resolve(timelinesOf('load-one')));
    expect(result.current).toMatchObject({ status: 'ready', timelines: timelinesOf('load-one') });
  });

  it('reuses a neighborhood it already has: a second hook is ready at once, with no fetch', async () => {
    const { fetchMock, pending } = stubDeferredFetch();
    const first = renderHook(() => useTimelines('reuse'));
    await act(async () => pending[0]!.resolve(timelinesOf('reuse')));
    expect(first.result.current.status).toBe('ready');

    const second = renderHook(() => useTimelines('reuse'));
    expect(second.result.current).toMatchObject({ status: 'ready', timelines: timelinesOf('reuse') });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('has two hooks that ask at the same time share one request', async () => {
    const { fetchMock, pending } = stubDeferredFetch();
    const first = renderHook(() => useTimelines('shared'));
    const second = renderHook(() => useTimelines('shared'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first.result.current.status).toBe('loading');
    expect(second.result.current.status).toBe('loading');
    await act(async () => pending[0]!.resolve(timelinesOf('shared')));
    expect(first.result.current).toMatchObject({ status: 'ready', timelines: timelinesOf('shared') });
    expect(second.result.current).toMatchObject({ status: 'ready', timelines: timelinesOf('shared') });
  });

  it('does not fetch again when the slug goes away and comes back', async () => {
    const { fetchMock, pending } = stubDeferredFetch();
    const { result, rerender } = renderHook(({ nb }) => useTimelines(nb), {
      initialProps: { nb: 'back' as string | null },
    });
    await act(async () => pending[0]!.resolve(timelinesOf('back')));
    rerender({ nb: null });
    expect(result.current).toMatchObject({ status: 'idle', timelines: null });
    rerender({ nb: 'back' });
    expect(result.current).toMatchObject({ status: 'ready', timelines: timelinesOf('back') });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  describe('when the request fails', () => {
    it('gives error, and no timelines', async () => {
      const { pending } = stubDeferredFetch();
      const { result } = renderHook(() => useTimelines('fail-status'));
      await act(async () => pending[0]!.fail(404));
      expect(result.current).toMatchObject({ status: 'error', timelines: null });
    });

    it('gives error for a network failure and for a body of the wrong shape', async () => {
      const fetchMock = vi
        .fn()
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockResolvedValueOnce(new Response(JSON.stringify([1, 2, 3])));
      vi.stubGlobal('fetch', fetchMock);
      const network = renderHook(() => useTimelines('fail-network'));
      await waitFor(() => expect(network.result.current.status).toBe('error'));
      const shape = renderHook(() => useTimelines('fail-shape'));
      await waitFor(() => expect(shape.result.current.status).toBe('error'));
    });

    it('does not cache the failure: a new hook asks again', async () => {
      const { fetchMock, pending } = stubDeferredFetch();
      const first = renderHook(() => useTimelines('fail-uncached'));
      await act(async () => pending[0]!.fail());
      expect(first.result.current.status).toBe('error');

      const second = renderHook(() => useTimelines('fail-uncached'));
      expect(second.result.current.status).toBe('loading');
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('fetches again on retry(), and is loading meanwhile', async () => {
      const { fetchMock, pending } = stubDeferredFetch();
      const { result } = renderHook(() => useTimelines('retry'));
      await act(async () => pending[0]!.fail());
      expect(result.current.status).toBe('error');

      act(() => result.current.retry());
      expect(result.current.status).toBe('loading');
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(fetchMock).toHaveBeenLastCalledWith(urlOf('retry'));
      await act(async () => pending[1]!.resolve(timelinesOf('retry')));
      expect(result.current).toMatchObject({ status: 'ready', timelines: timelinesOf('retry') });
    });

    it('can fail again after a retry, and be retried again', async () => {
      const { fetchMock, pending } = stubDeferredFetch();
      const { result } = renderHook(() => useTimelines('retry-twice'));
      await act(async () => pending[0]!.fail());
      act(() => result.current.retry());
      await act(async () => pending[1]!.fail());
      expect(result.current.status).toBe('error');
      act(() => result.current.retry());
      expect(result.current.status).toBe('loading');
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });
  });

  it('asks again, and shows loading rather than the old error, when the user comes back to a neighborhood that failed', async () => {
    const { fetchMock, pending } = stubDeferredFetch();
    const { result, rerender } = renderHook(({ nb }) => useTimelines(nb), { initialProps: { nb: 'back-fail' } });
    await act(async () => pending[0]!.fail());
    expect(result.current.status).toBe('error');

    rerender({ nb: 'back-ok' });
    await act(async () => pending[1]!.resolve(timelinesOf('back-ok')));
    expect(result.current.status).toBe('ready');

    rerender({ nb: 'back-fail' });
    expect(result.current).toMatchObject({ status: 'loading', timelines: null });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await act(async () => pending[2]!.resolve(timelinesOf('back-fail')));
    expect(result.current).toMatchObject({ status: 'ready', timelines: timelinesOf('back-fail') });
  });

  describe('when the slug changes while a request is in flight', () => {
    it('never lets the old response replace the new state, whichever arrives first', async () => {
      const { pending } = stubDeferredFetch();
      const { result, rerender } = renderHook(({ nb }) => useTimelines(nb), { initialProps: { nb: 'old-first' } });
      rerender({ nb: 'new-first' });
      expect(result.current).toMatchObject({ status: 'loading', timelines: null });

      // The old neighborhood answers first: the hook is still waiting for the new one.
      await act(async () => pending[0]!.resolve(timelinesOf('old-first')));
      expect(result.current).toMatchObject({ status: 'loading', timelines: null });
      await act(async () => pending[1]!.resolve(timelinesOf('new-first')));
      expect(result.current).toMatchObject({ status: 'ready', timelines: timelinesOf('new-first') });
    });

    it('keeps the new state when the old response arrives last', async () => {
      const { pending } = stubDeferredFetch();
      const { result, rerender } = renderHook(({ nb }) => useTimelines(nb), { initialProps: { nb: 'old-last' } });
      rerender({ nb: 'new-last' });
      await act(async () => pending[1]!.resolve(timelinesOf('new-last')));
      expect(result.current).toMatchObject({ status: 'ready', timelines: timelinesOf('new-last') });
      await act(async () => pending[0]!.resolve(timelinesOf('old-last')));
      expect(result.current).toMatchObject({ status: 'ready', timelines: timelinesOf('new-last') });
    });

    it('keeps the new state when the old request fails after the switch', async () => {
      const { pending } = stubDeferredFetch();
      const { result, rerender } = renderHook(({ nb }) => useTimelines(nb), { initialProps: { nb: 'old-fails' } });
      rerender({ nb: 'new-ok' });
      await act(async () => pending[0]!.fail());
      expect(result.current).toMatchObject({ status: 'loading', timelines: null });
      await act(async () => pending[1]!.resolve(timelinesOf('new-ok')));
      expect(result.current).toMatchObject({ status: 'ready', timelines: timelinesOf('new-ok') });
    });

    it('goes idle when the selection is cleared, and ignores the late response', async () => {
      const { pending } = stubDeferredFetch();
      const { result, rerender } = renderHook(({ nb }) => useTimelines(nb), {
        initialProps: { nb: 'cleared' as string | null },
      });
      rerender({ nb: null });
      await act(async () => pending[0]!.resolve(timelinesOf('cleared')));
      expect(result.current).toMatchObject({ status: 'idle', timelines: null });
    });
  });

  // The window: a neighborhood finishes loading after React rendered "loading" for it but before the effect that
  // would have registered a listener for it. Its first request was abandoned when the user left it, so nothing is
  // listening, and the effect finds the cache already full. Without a render of its own the panel stays on loading.
  it('is ready when the neighborhood it came back to finished loading between the render and the effect', async () => {
    const reactGlobals = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const actEnvironment = reactGlobals.IS_REACT_ACT_ENVIRONMENT;
    // Outside act, React lets a transition render yield to the browser, which is how a request can finish mid-render.
    reactGlobals.IS_REACT_ACT_ENVIRONMENT = false;
    const log: string[] = [];
    const statuses: string[] = [];
    const pending: ((body: unknown) => void)[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            // A plain object, so the body is read in microtasks only.
            pending.push((body) =>
              resolve({ ok: true, status: 200, json: () => (log.push('json'), Promise.resolve(body)) } as Response),
            );
          }),
      ),
    );

    let armed = false;
    function Probe({ nb }: { nb: string }) {
      const state = useTimelines(nb);
      statuses.push(`${nb}:${state.status}`);
      return null;
    }
    // Rendered after the probe in the same pass: it finishes the first request of A, then keeps React busy for longer
    // than a time slice, so React yields before it commits and the request completes in the gap.
    function Busy() {
      if (armed) {
        armed = false;
        log.push('finish A');
        pending[0]!(timelinesOf('A'));
        const end = performance.now() + 25;
        while (performance.now() < end) {
          /* wait */
        }
      }
      return null;
    }
    const harness = (nb: string) => createElement('div', null, createElement(Probe, { nb }), createElement(Busy));

    const container = document.createElement('div');
    const root = createRoot(container);
    try {
      root.render(harness('A'));
      await vi.waitFor(() => expect(pending).toHaveLength(1));
      root.render(harness('B'));
      await vi.waitFor(() => expect(pending).toHaveLength(2));

      armed = true;
      startTransition(() => root.render(harness('A')));
      await vi.waitFor(() => expect(statuses.at(-1)).toBe('A:ready'), { timeout: 500 });
      // The window was real: A's response had been read before this render was committed.
      expect(log).toEqual(['finish A', 'json']);
      expect(statuses.slice(-2)).toEqual(['A:loading', 'A:ready']);
    } finally {
      root.unmount();
      reactGlobals.IS_REACT_ACT_ENVIRONMENT = actEnvironment;
    }
  });
});
