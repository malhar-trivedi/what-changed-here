import { boundsRectangle } from './geometry';

describe('boundsRectangle', () => {
  it('is a closed polygon around the bounds, starting south-west', () => {
    expect(boundsRectangle([-122.43, 37.75, -122.4, 37.78])).toEqual({
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'Polygon',
        coordinates: [[[-122.43, 37.75], [-122.4, 37.75], [-122.4, 37.78], [-122.43, 37.78], [-122.43, 37.75]]],
      },
    });
  });
});
