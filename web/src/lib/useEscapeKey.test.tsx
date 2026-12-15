import { renderHook } from '@testing-library/react';
import { useEscapeKey } from './useEscapeKey';

const press = (key: string, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  document.dispatchEvent(event);
  return event;
};

describe('useEscapeKey', () => {
  it('calls the handler when Escape is pressed', () => {
    const handler = vi.fn();
    renderHook(() => useEscapeKey(handler));
    press('Escape');
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('ignores other keys', () => {
    const handler = vi.fn();
    renderHook(() => useEscapeKey(handler));
    press('Enter');
    press('a');
    expect(handler).not.toHaveBeenCalled();
  });

  it('ignores an Escape that something else already handled', () => {
    const handler = vi.fn();
    renderHook(() => useEscapeKey(handler));
    const early = (event: Event) => event.preventDefault();
    document.addEventListener('keydown', early, { capture: true });
    press('Escape');
    document.removeEventListener('keydown', early, { capture: true });
    expect(handler).not.toHaveBeenCalled();
  });

  it('stops listening on unmount', () => {
    const handler = vi.fn();
    const { unmount } = renderHook(() => useEscapeKey(handler));
    unmount();
    press('Escape');
    expect(handler).not.toHaveBeenCalled();
  });

  it('calls the newest handler without listening twice', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = renderHook(({ handler }) => useEscapeKey(handler), { initialProps: { handler: first } });
    rerender({ handler: second });
    press('Escape');
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});
