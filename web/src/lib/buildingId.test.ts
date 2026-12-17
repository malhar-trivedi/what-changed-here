import { pickBuildingId, pickSelection } from './buildingId';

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

describe('pickSelection', () => {
  const properties = { id: 'b1', nb: 'mission', cx: -122.4148, cy: 37.7599 };

  it('reports the id, neighborhood and center of the first feature that has them', () => {
    expect(pickSelection([{ properties }, { properties: { ...properties, id: 'b2' } }])).toEqual({
      id: 'b1',
      nb: 'mission',
      cx: -122.4148,
      cy: 37.7599,
    });
  });

  it('is null when nothing is rendered under the click', () => {
    expect(pickSelection([])).toBeNull();
  });

  it('skips a feature that lacks a string id or a numeric center, and takes the next one', () => {
    const second = { properties: { ...properties, id: 'b2' } };
    expect(pickSelection([{ properties: { ...properties, id: 7 } }, second])?.id).toBe('b2');
    expect(pickSelection([{ properties: { ...properties, cx: '1' } }, second])?.id).toBe('b2');
    expect(pickSelection([{ properties: { ...properties, cy: undefined } }, second])?.id).toBe('b2');
    expect(pickSelection([{ properties: { ...properties, cx: null } }, second])?.id).toBe('b2');
    expect(pickSelection([{ properties: null }, second])?.id).toBe('b2');
  });

  it('skips a feature that has no neighborhood, which could not open a panel', () => {
    const { nb: _nb, ...withoutNb } = properties;
    expect(pickSelection([{ properties: withoutNb }])).toBeNull();
    expect(pickSelection([{ properties: { ...properties, nb: 3 } }])).toBeNull();
  });

  it('is null when no feature qualifies', () => {
    expect(pickSelection([{ properties: { id: 'b1' } }, { properties: {} }])).toBeNull();
  });
});
