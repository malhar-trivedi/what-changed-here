import { useCallback, useEffect, useRef, useState } from 'react';
import { PLAYBACK_INTERVAL_MS, nextPlaybackYear, playbackStart } from './playback';

type Options = {
  year: number;
  min: number;
  max: number;
  onChange: (year: number) => void;
};

/** Steps the selected year forward on a timer. Pure stepping rules live in `playback.ts`. */
export function usePlayback({ year, min, max, onChange }: Options) {
  const [playing, setPlaying] = useState(false);
  /** Newest options, so the long-lived timer never acts on stale ones. */
  const latest = useRef({ year, min, max, onChange });
  useEffect(() => {
    latest.current = { year, min, max, onChange };
  });

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      const current = latest.current;
      const step = nextPlaybackYear(current.year, current.min, current.max);
      // Steps that fire before React renders the last one must still chain from it.
      current.year = step.year;
      current.onChange(step.year);
      if (step.done) setPlaying(false);
    }, PLAYBACK_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [playing]);

  const stop = useCallback(() => setPlaying(false), []);

  const toggle = useCallback(() => {
    if (playing) {
      setPlaying(false);
      return;
    }
    const current = latest.current;
    const start = playbackStart(current.year, current.min, current.max);
    if (start !== current.year) current.onChange(start);
    setPlaying(true);
  }, [playing]);

  return { playing, toggle, stop };
}
