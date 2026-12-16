import { coverageNote, legendHeading, LEGEND_ROWS } from './legend';
import { CHANGE_COLORS, UNCHANGED_OPACITY } from './mapStyle';

describe('legendHeading', () => {
  it('names the selected year', () => {
    expect(legendHeading(2020)).toBe('Changes in 2020');
    expect(legendHeading(2014)).toBe('Changes in 2014');
  });
});

describe('LEGEND_ROWS', () => {
  it('has the four meanings in order, each with the color the map uses', () => {
    expect(LEGEND_ROWS.map(({ color, label }) => ({ color, label }))).toEqual([
      { color: '#2BB3A3', label: 'Business registered here' },
      { color: '#E8663D', label: 'Business closed here' },
      { color: '#E0A030', label: 'Both registered and closed' },
      { color: '#6E8388', label: 'No change' },
    ]);
  });

  it('draws only the "No change" swatch faded, at the opacity the map gives unchanged buildings', () => {
    expect(LEGEND_ROWS.map((row) => row.opacity)).toEqual([1, 1, 1, UNCHANGED_OPACITY]);
    const faded = LEGEND_ROWS.filter((row) => row.opacity < 1);
    expect(faded.map((row) => row.label)).toEqual(['No change']);
  });

  it('uses the shared constant, so the swatch cannot drift from the map', () => {
    expect(UNCHANGED_OPACITY).toBe(0.35);
    expect(LEGEND_ROWS.find((row) => row.label === 'No change')?.opacity).toBe(UNCHANGED_OPACITY);
  });

  it('takes the colors from CHANGE_COLORS, not from copies', () => {
    expect(LEGEND_ROWS.map((row) => row.color)).toEqual([
      CHANGE_COLORS.arrivals,
      CHANGE_COLORS.departures,
      CHANGE_COLORS.both,
      CHANGE_COLORS.none,
    ]);
  });
});

describe('coverageNote', () => {
  it('names the area, capitalised', () => {
    expect(coverageNote('mission')).toBe('Data covers the Mission so far.');
    expect(coverageNote('sunset')).toBe('Data covers the Sunset so far.');
  });

  it('leaves an area that is already capitalised as it is', () => {
    expect(coverageNote('Mission')).toBe('Data covers the Mission so far.');
  });

  it('says the data covers all of San Francisco for the whole-city bundle', () => {
    expect(coverageNote('san-francisco')).toBe('Data covers all of San Francisco.');
  });
});
