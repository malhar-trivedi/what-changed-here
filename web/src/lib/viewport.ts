/** Below this width the layout is the phone one: bottom sheet, collapsed legend. */
export const NARROW_BREAKPOINT_PX = 640;

export const isNarrowWidth = (width: number): boolean => width < NARROW_BREAKPOINT_PX;
