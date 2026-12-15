import { act, renderHook } from '@testing-library/react';
import { useResettingToggle } from './useResettingToggle';

describe('useResettingToggle', () => {
  it('starts off', () => {
    const { result } = renderHook(() => useResettingToggle(['a', 1]));
    expect(result.current[0]).toBe(false);
  });

  it('flips on and off', () => {
    const { result } = renderHook(() => useResettingToggle(['a', 1]));
    act(() => result.current[1]());
    expect(result.current[0]).toBe(true);
    act(() => result.current[1]());
    expect(result.current[0]).toBe(false);
  });

  it('stays on across renders when the scope values are the same', () => {
    const list = ['x'];
    const { result, rerender } = renderHook(({ scope }) => useResettingToggle(scope), {
      initialProps: { scope: [list, 2020] as readonly unknown[] },
    });
    act(() => result.current[1]());
    rerender({ scope: [list, 2020] });
    expect(result.current[0]).toBe(true);
  });

  it('goes back off when a scope value changes, and a later toggle works from there', () => {
    const first = ['x'];
    const second = ['y'];
    const { result, rerender } = renderHook(({ scope }) => useResettingToggle(scope), {
      initialProps: { scope: [first, 2020] as readonly unknown[] },
    });
    act(() => result.current[1]());
    expect(result.current[0]).toBe(true);

    rerender({ scope: [first, 2021] });
    expect(result.current[0]).toBe(false);

    act(() => result.current[1]());
    expect(result.current[0]).toBe(true);
    rerender({ scope: [second, 2021] });
    expect(result.current[0]).toBe(false);
  });

  it('does not come back on when the scope returns to an earlier value', () => {
    const { result, rerender } = renderHook(({ scope }) => useResettingToggle(scope), {
      initialProps: { scope: [2020] as readonly unknown[] },
    });
    act(() => result.current[1]());
    rerender({ scope: [2021] });
    rerender({ scope: [2020] });
    expect(result.current[0]).toBe(false);
  });
});
