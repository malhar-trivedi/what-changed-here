import { pickBuildingId } from './buildingId';

describe('pickBuildingId', () => {
  it('returns the id of the first clicked feature', () => {
    expect(pickBuildingId([{ properties: { id: 'a' } }, { properties: { id: 'b' } }])).toBe('a');
  });

  it('is null when nothing was clicked', () => {
    expect(pickBuildingId([])).toBeNull();
  });

  it('is null when the feature has no usable id', () => {
    expect(pickBuildingId([{ properties: {} }])).toBeNull();
    expect(pickBuildingId([{ properties: { id: 7 } }])).toBeNull();
  });
});
