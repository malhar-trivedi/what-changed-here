import {
  CASING_COLOR,
  CHANGE_COLORS,
  COVERAGE_COLOR,
  COVERAGE_LAYER_ID,
  COVERAGE_SOURCE_ID,
  MAX_BOUNDS,
  MIN_ZOOM,
  OUTLINE_CASING_LAYER_ID,
  OUTLINE_LAYER_ID,
  UNCHANGED_OPACITY,
  fillColorExpression,
  fillOpacityExpression,
  selectedOutlineFilter,
} from './mapStyle';

// Web Mercator on 512 px tiles, as MapLibre does it: pixels spanned by a lon/lat box at a zoom.
function boxPixels([[west, south], [east, north]]: [[number, number], [number, number]], zoom: number) {
  const world = 512 * 2 ** zoom;
  const y = (lat: number) => (0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI)) * world;
  return { width: ((east - west) / 360) * world, height: y(south) - y(north) };
}

describe('the San Francisco sandbox', () => {
  it('limits the map to the agreed west, south, east, north box', () => {
    expect(MAX_BOUNDS).toEqual([[-122.56, 37.68], [-122.32, 37.86]]);
  });

  it('has a minimum zoom of 11', () => {
    expect(MIN_ZOOM).toBe(11);
  });

  it('lets a wide window show the whole city at the minimum zoom', () => {
    // The city is roughly 0.16 degrees of longitude by 0.125 of latitude.
    const city: [[number, number], [number, number]] = [[-122.515, 37.708], [-122.355, 37.833]];
    const { width, height } = boxPixels(city, MIN_ZOOM);
    expect(width).toBeLessThan(1024);
    expect(height).toBeLessThan(600);
  });

  it('is not zoomed out further than needed for that', () => {
    // One zoom level in, the city no longer fits a 600 px tall window, so the minimum is the right order.
    const city: [[number, number], [number, number]] = [[-122.515, 37.708], [-122.355, 37.833]];
    expect(boxPixels(city, MIN_ZOOM + 1).height).toBeGreaterThan(600);
  });

  it('has the sandbox itself fit a 1024 by 768 window at the minimum zoom', () => {
    const { width, height } = boxPixels(MAX_BOUNDS, MIN_ZOOM);
    expect(width).toBeLessThan(1024);
    expect(height).toBeLessThan(768);
  });
});

describe('layer ids and colors', () => {
  it('names the casing, the outline and the coverage outline', () => {
    expect(OUTLINE_CASING_LAYER_ID).toBe('buildings-outline-casing');
    expect(OUTLINE_LAYER_ID).toBe('buildings-outline');
    expect(COVERAGE_SOURCE_ID).toBe('coverage');
    expect(COVERAGE_LAYER_ID).toBe('coverage-outline');
  });

  it('uses a dark casing and a slate coverage outline', () => {
    expect(CASING_COLOR).toBe('#1F2A2E');
    expect(COVERAGE_COLOR).toBe('#6E8388');
  });
});

describe('change colors', () => {
  it('uses the agreed palette', () => {
    expect(CHANGE_COLORS).toEqual({
      arrivals: '#2BB3A3',
      departures: '#E8663D',
      both: '#E0A030',
      none: '#6E8388',
      selected: '#C9A8FF',
    });
  });
});

describe('fillColorExpression', () => {
  it('maps the year code to teal, coral, amber and falls back to slate', () => {
    expect(fillColorExpression(2020)).toEqual([
      'match',
      ['get', 'y2020'],
      1,
      '#2BB3A3',
      2,
      '#E8663D',
      3,
      '#E0A030',
      '#6E8388',
    ]);
  });

  it('reads the property of the given year', () => {
    expect(fillColorExpression(2014)[1]).toEqual(['get', 'y2014']);
  });
});

describe('fillOpacityExpression', () => {
  it('makes changed buildings clearly more opaque than unchanged ones', () => {
    expect(fillOpacityExpression(2021)).toEqual(['match', ['get', 'y2021'], [1, 2, 3], 0.85, 0.35]);
  });

  it('falls back to the exported UNCHANGED_OPACITY, the value the legend swatch uses', () => {
    const expression = fillOpacityExpression(2021);
    expect(expression[expression.length - 1]).toBe(UNCHANGED_OPACITY);
  });
});

describe('the storefront-only expressions', () => {
  it('color from s<year>, falling back to y<year> for a building that has no storefront code', () => {
    expect(fillColorExpression(2020, true)).toEqual([
      'match',
      ['coalesce', ['get', 's2020'], ['get', 'y2020']],
      1,
      '#2BB3A3',
      2,
      '#E8663D',
      3,
      '#E0A030',
      '#6E8388',
    ]);
  });

  it('set the opacity from s<year>, falling back to y<year> in the same way', () => {
    expect(fillOpacityExpression(2021, true)).toEqual([
      'match',
      ['coalesce', ['get', 's2021'], ['get', 'y2021']],
      [1, 2, 3],
      0.85,
      0.35,
    ]);
  });

  it('read y<year> alone when every registration is shown', () => {
    expect(fillColorExpression(2020, false)).toEqual(fillColorExpression(2020));
    expect(fillOpacityExpression(2020, false)).toEqual(fillOpacityExpression(2020));
  });
});

describe('selectedOutlineFilter', () => {
  it('matches the selected building id', () => {
    expect(selectedOutlineFilter('abc')).toEqual(['==', ['get', 'id'], 'abc']);
  });

  it('matches nothing when no building is selected', () => {
    expect(selectedOutlineFilter(null)).toEqual(['==', ['get', 'id'], '']);
  });
});
