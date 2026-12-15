import { act, renderHook } from '@testing-library/react';
import { StrictMode, useState } from 'react';
import { PLAYBACK_INTERVAL_MS } from './playback';
import { usePlayback } from './usePlayback';

/** The hook next to the year state that the app keeps, the way App.tsx wires them. */
function useHarness(start: number, min = 2014, max = 2026) {
  const [year, setYear] = useState(start);
  const playback = usePlayback({ year, min, max, onChange: setYear });
  return { year, ...playback };
}

const tick = (times = 1) => act(() => vi.advanceTimersByTime(PLAYBACK_INTERVAL_MS * times));

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('usePlayback', () => {
  it('does nothing until play is pressed', () => {
    const { result } = renderHook(() => useHarness(2020));
    tick(3);
    expect(result.current.playing).toBe(false);
    expect(result.current.year).toBe(2020);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('steps one year per interval once playing', () => {
    const { result } = renderHook(() => useHarness(2020));
    act(() => result.current.toggle());
    expect(result.current.playing).toBe(true);
    expect(result.current.year).toBe(2020);
    tick();
    expect(result.current.year).toBe(2021);
    tick();
    expect(result.current.year).toBe(2022);
  });

  it('chains steps that fire before React has rendered the last one', () => {
    const { result } = renderHook(() => useHarness(2020));
    act(() => result.current.toggle());
    tick(3);
    expect(result.current.year).toBe(2023);
  });

  it('stops by itself on the last year', () => {
    const { result } = renderHook(() => useHarness(2024));
    act(() => result.current.toggle());
    tick(2);
    expect(result.current.year).toBe(2026);
    expect(result.current.playing).toBe(false);
    tick(3);
    expect(result.current.year).toBe(2026);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('pauses on a second toggle and keeps the year', () => {
    const { result } = renderHook(() => useHarness(2020));
    act(() => result.current.toggle());
    tick();
    act(() => result.current.toggle());
    expect(result.current.playing).toBe(false);
    tick(3);
    expect(result.current.year).toBe(2021);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('plays on from the paused year', () => {
    const { result } = renderHook(() => useHarness(2020));
    act(() => result.current.toggle());
    tick();
    act(() => result.current.toggle());
    act(() => result.current.toggle());
    tick();
    expect(result.current.year).toBe(2022);
  });

  it('goes back to the first year at once when played from the last year', () => {
    const { result } = renderHook(() => useHarness(2026));
    act(() => result.current.toggle());
    expect(result.current.playing).toBe(true);
    expect(result.current.year).toBe(2014);
    tick();
    expect(result.current.year).toBe(2015);
  });

  it('stop pauses, and is harmless when already paused', () => {
    const { result } = renderHook(() => useHarness(2020));
    act(() => result.current.stop());
    expect(result.current.playing).toBe(false);
    act(() => result.current.toggle());
    act(() => result.current.stop());
    expect(result.current.playing).toBe(false);
    tick(2);
    expect(result.current.year).toBe(2020);
  });

  it('clears its timer on unmount', () => {
    const { result, unmount } = renderHook(() => useHarness(2020));
    act(() => result.current.toggle());
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps a single timer under StrictMode, which mounts effects twice', () => {
    const { result } = renderHook(() => useHarness(2020), { wrapper: StrictMode });
    act(() => result.current.toggle());
    expect(vi.getTimerCount()).toBe(1);
    tick();
    expect(result.current.year).toBe(2021);
  });
});
