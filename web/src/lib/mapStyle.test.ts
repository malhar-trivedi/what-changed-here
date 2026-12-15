import {
  CHANGE_COLORS,
  fillColorExpression,
  fillOpacityExpression,
  selectedOutlineFilter,
} from './mapStyle';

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
});

describe('selectedOutlineFilter', () => {
  it('matches the selected building id', () => {
    expect(selectedOutlineFilter('abc')).toEqual(['==', ['get', 'id'], 'abc']);
  });

  it('matches nothing when no building is selected', () => {
    expect(selectedOutlineFilter(null)).toEqual(['==', ['get', 'id'], '']);
  });
});
