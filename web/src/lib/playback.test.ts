import { PLAYBACK_INTERVAL_MS, nextPlaybackYear, playbackStart } from './playback';

describe('PLAYBACK_INTERVAL_MS', () => {
  it('lets each year sit for under a second so 2014 to 2026 plays in about a dozen seconds', () => {
    expect(PLAYBACK_INTERVAL_MS).toBe(900);
  });
});

describe('playbackStart', () => {
  it('starts from the selected year', () => {
    expect(playbackStart(2020, 2014, 2026)).toBe(2020);
    expect(playbackStart(2014, 2014, 2026)).toBe(2014);
    expect(playbackStart(2025, 2014, 2026)).toBe(2025);
  });

  it('restarts from the first year when already on the last one', () => {
    expect(playbackStart(2026, 2014, 2026)).toBe(2014);
  });

  it('restarts from the first year when past the last one', () => {
    expect(playbackStart(2030, 2014, 2026)).toBe(2014);
  });
});

describe('nextPlaybackYear', () => {
  it('moves one year ahead and keeps going', () => {
    expect(nextPlaybackYear(2020, 2014, 2026)).toEqual({ year: 2021, done: false });
    expect(nextPlaybackYear(2014, 2014, 2026)).toEqual({ year: 2015, done: false });
  });

  it('is done on reaching the last year', () => {
    expect(nextPlaybackYear(2025, 2014, 2026)).toEqual({ year: 2026, done: true });
  });

  it('stays on the last year, done, when already there', () => {
    expect(nextPlaybackYear(2026, 2014, 2026)).toEqual({ year: 2026, done: true });
  });

  it('never goes beyond the last year', () => {
    expect(nextPlaybackYear(2040, 2014, 2026)).toEqual({ year: 2026, done: true });
  });

  it('never goes before the first year', () => {
    expect(nextPlaybackYear(2010, 2014, 2026)).toEqual({ year: 2014, done: false });
  });

  it('handles a one-year range', () => {
    expect(nextPlaybackYear(2020, 2020, 2020)).toEqual({ year: 2020, done: true });
  });
});
