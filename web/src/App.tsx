import { useCallback, useMemo, useState } from 'react';
import { BuildingPanel } from './components/BuildingPanel';
import { Footer } from './components/Footer';
import { Legend } from './components/Legend';
import { MapView } from './components/MapView';
import { TurnoverStrip } from './components/TurnoverStrip';
import { YearSlider } from './components/YearSlider';
import type { Bundle } from './data/load';
import type { Selection, Tenant } from './data/types';
import { useBundle } from './data/useBundle';
import { useTimelines } from './data/useTimelines';
import { turnoverFromNeighborhoods, turnoverSummary } from './lib/turnover';
import { usePlayback } from './lib/usePlayback';
import { initialYear } from './lib/years';

export default function App() {
  const state = useBundle();

  if (state.status === 'loading') {
    return (
      <div className="screen-message" role="status">
        <span className="screen-pulse" aria-hidden="true" />
        Loading map data…
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <div className="screen-message" role="alert">
        <h1>What Changed Here</h1>
        <p>{state.message}</p>
        <button type="button" className="reload-button" onClick={() => window.location.reload()}>
          Reload
        </button>
      </div>
    );
  }
  return <Loaded bundle={state.bundle} />;
}

const NO_TENANTS: readonly Tenant[] = [];

function Loaded({ bundle: { meta, neighborhoods } }: { bundle: Bundle }) {
  const [year, setYear] = useState(() => initialYear(meta));
  const [selection, setSelection] = useState<Selection | null>(null);
  // Landlords, unit-level and building-name registrations are hidden until asked for.
  const [storefrontOnly, setStorefrontOnly] = useState(true);
  // The invitation to click stays until the first building has been picked, then never returns.
  const [everSelected, setEverSelected] = useState(false);
  const handleSelect = useCallback((next: Selection | null) => {
    setSelection(next);
    if (next !== null) setEverSelected(true);
  }, []);
  // The businesses of the selected building's neighborhood load on demand; the strip needs none of them.
  const { status: timelinesStatus, timelines, retry } = useTimelines(selection?.nb ?? null);
  const turnover = useMemo(
    () => turnoverFromNeighborhoods(neighborhoods, null, storefrontOnly),
    [neighborhoods, storefrontOnly],
  );
  // The strip is mouse-only and hidden from screen readers, so the slider says the selected year's counts itself.
  const selectedRow = turnover.find((row) => row.year === year);
  const playback = usePlayback({ year, min: meta.first_year, max: meta.last_year, onChange: setYear });
  const { stop } = playback;
  // Taking the slider by hand ends playback; it never fights the user for the year.
  const handleYearChange = useCallback(
    (next: number) => {
      stop();
      setYear(next);
    },
    [stop],
  );

  return (
    <div className="app">
      <MapView
        meta={meta}
        year={year}
        storefrontOnly={storefrontOnly}
        selection={selection}
        onSelect={handleSelect}
      />
      <h1 className="app-title">What Changed Here</h1>
      {!everSelected && (
        <p className="map-hint" role="note" data-testid="map-hint">
          Click a building to see who was registered there.
        </p>
      )}
      <Legend
        year={year}
        area={meta.area}
        selectedId={selection?.id ?? null}
        storefrontOnly={storefrontOnly}
        onStorefrontOnlyChange={setStorefrontOnly}
      />
      <div className="bottom-stack">
        {selection !== null && (
          <BuildingPanel
            key={selection.id}
            status={timelinesStatus === 'idle' ? 'loading' : timelinesStatus}
            onRetry={retry}
            tenants={timelines?.[selection.id] ?? NO_TENANTS}
            year={year}
            firstYear={meta.first_year}
            lastYear={meta.last_year}
            storefrontOnly={storefrontOnly}
            onShowAll={() => setStorefrontOnly(false)}
            onClose={() => setSelection(null)}
          />
        )}
        <div className="bottom-bar">
          <YearSlider
            year={year}
            min={meta.first_year}
            max={meta.last_year}
            playing={playback.playing}
            onChange={handleYearChange}
            onTogglePlay={playback.toggle}
            strip={<TurnoverStrip rows={turnover} year={year} />}
            valueText={selectedRow ? turnoverSummary(selectedRow) : undefined}
          />
          <Footer registryAsOf={meta.registry_as_of} overtureRelease={meta.overture_release} />
        </div>
      </div>
    </div>
  );
}
