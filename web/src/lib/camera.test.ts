import { SELECT_DURATION_MS, SELECT_MIN_ZOOM, SHEET_HEIGHT_FRACTION, PANEL_WIDTH_PX, selectionCamera } from './camera';

const center: [number, number] = [-122.4148, 37.7599];

describe('selectionCamera constants', () => {
  it('uses the agreed values', () => {
    expect(SELECT_MIN_ZOOM).toBe(16.5);
    expect(SELECT_DURATION_MS).toBe(500);
    expect(PANEL_WIDTH_PX).toBe(360);
    expect(SHEET_HEIGHT_FRACTION).toBe(0.45);
  });
});

describe('selectionCamera', () => {
  it('eases to the center, zooming in to 16.5 from further out', () => {
    expect(selectionCamera({ center, zoom: 14.5, width: 1280, height: 800 })).toMatchObject({
      center,
      zoom: 16.5,
      duration: 500,
    });
  });

  it('never zooms out: it keeps a zoom above 16.5', () => {
    expect(selectionCamera({ center, zoom: 17.25, width: 1280, height: 800 }).zoom).toBe(17.25);
    expect(selectionCamera({ center, zoom: 16.5, width: 1280, height: 800 }).zoom).toBe(16.5);
    expect(selectionCamera({ center, zoom: 16.4, width: 1280, height: 800 }).zoom).toBe(16.5);
  });

  // MapLibre keeps any padding side that an easeTo does not name, so every call must name all four.
  it('on a wide screen leaves room for the 360 px panel on the right, and zeroes the other sides', () => {
    expect(selectionCamera({ center, zoom: 14.5, width: 1280, height: 800 }).padding).toEqual({
      top: 0,
      left: 0,
      bottom: 0,
      right: 360,
    });
  });

  it('treats exactly 640 px as wide', () => {
    expect(selectionCamera({ center, zoom: 14.5, width: 640, height: 800 }).padding).toEqual({
      top: 0,
      left: 0,
      bottom: 0,
      right: 360,
    });
  });

  it('on a narrow screen leaves room for the bottom sheet, 45 percent of the height, and zeroes the other sides', () => {
    expect(selectionCamera({ center, zoom: 14.5, width: 639, height: 800 }).padding).toEqual({
      top: 0,
      left: 0,
      right: 0,
      bottom: 360,
    });
    expect(selectionCamera({ center, zoom: 14.5, width: 390, height: 667 }).padding).toEqual({
      top: 0,
      left: 0,
      right: 0,
      bottom: 300,
    });
  });

  it('rounds the sheet padding to whole pixels', () => {
    expect(selectionCamera({ center, zoom: 14.5, width: 390, height: 844 }).padding).toEqual({
      top: 0,
      left: 0,
      right: 0,
      bottom: 380,
    });
  });

  it('never carries both a bottom and a right padding, so a screen change cannot stack them', () => {
    for (const [width, height] of [[390, 844], [844, 390], [1280, 800], [639, 600], [640, 600]] as const) {
      const { bottom, right } = selectionCamera({ center, zoom: 14.5, width, height }).padding;
      expect(bottom === 0 || right === 0).toBe(true);
    }
  });
});
