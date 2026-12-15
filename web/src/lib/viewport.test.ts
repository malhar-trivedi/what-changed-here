import { NARROW_BREAKPOINT_PX, isNarrowWidth } from './viewport';

describe('isNarrowWidth', () => {
  it('is true under 640 px and false from 640 px', () => {
    expect(NARROW_BREAKPOINT_PX).toBe(640);
    expect(isNarrowWidth(639)).toBe(true);
    expect(isNarrowWidth(640)).toBe(false);
    expect(isNarrowWidth(1440)).toBe(false);
    expect(isNarrowWidth(320)).toBe(true);
  });
});
