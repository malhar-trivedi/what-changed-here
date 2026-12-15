type Props = {
  year: number;
  min: number;
  max: number;
  onChange: (year: number) => void;
};

export function YearSlider({ year, min, max, onChange }: Props) {
  return (
    <div className="year-slider">
      <output className="year-numeral" data-testid="year-numeral" htmlFor="year-range">
        {year}
      </output>
      <input
        id="year-range"
        className="year-range"
        type="range"
        aria-label="Year"
        min={min}
        max={max}
        step={1}
        value={year}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );
}
