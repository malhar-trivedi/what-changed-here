import type { ReactNode } from 'react';

type Props = {
  year: number;
  min: number;
  max: number;
  /** Whether the years are stepping forward on their own. */
  playing: boolean;
  onChange: (year: number) => void;
  onTogglePlay: () => void;
  /** Shown above the range in the same column, such as the turnover strip. */
  strip?: ReactNode;
  /** What a screen reader says for the selected year instead of the bare number, as `aria-valuetext`. */
  valueText?: string;
};

function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
      <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" fill="currentColor" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
      <rect x="6" y="5" width="4.5" height="14" rx="1" fill="currentColor" />
      <rect x="13.5" y="5" width="4.5" height="14" rx="1" fill="currentColor" />
    </svg>
  );
}

export function YearSlider({ year, min, max, playing, onChange, onTogglePlay, strip, valueText }: Props) {
  return (
    <div className="year-slider">
      <button
        type="button"
        className="play-button"
        aria-label={playing ? 'Pause' : 'Play'}
        onClick={onTogglePlay}
      >
        {playing ? <PauseIcon /> : <PlayIcon />}
      </button>
      {/* aria-live off: while playing, a screen reader should not read out every year. */}
      <output className="year-numeral" data-testid="year-numeral" htmlFor="year-range" aria-live="off">
        {year}
      </output>
      {/* The strip and the range share one column, so the strip's columns line up with the thumb. */}
      <div className="year-track">
        {strip}
        <input
          id="year-range"
          className="year-range"
          type="range"
          aria-label="Year"
          min={min}
          max={max}
          step={1}
          value={year}
          aria-valuetext={valueText}
          onChange={(event) => onChange(Number(event.target.value))}
        />
      </div>
    </div>
  );
}
