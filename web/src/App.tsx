import { useCallback, useMemo, useState } from 'react';
import { AddressSearch } from './components/AddressSearch';
import { BuildingPanel } from './components/BuildingPanel';
import { Credits } from './components/Credits';
import { Footer } from './components/Footer';
import { Legend } from './components/Legend';
import { MapView, type FocusBounds } from './components/MapView';
import { NeighborhoodPicker } from './components/NeighborhoodPicker';
import { PlaceCard } from './components/PlaceCard';
import { PlaceChips } from './components/PlaceChips';
import { TurnoverStrip } from './components/TurnoverStrip';
import { YearSlider } from './components/YearSlider';
import type { Bundle } from './data/load';
import type { Selection, Tenant } from './data/types';
import { useBundle } from './data/useBundle';
import { usePlaces } from './data/usePlaces';
import { useSearchIndex } from './data/useSearchIndex';
import { useTimelines } from './data/useTimelines';
import { PLACE_GROUPS, placeStacks, stackOf, type PlaceSelection } from './lib/places';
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
  // The Overture places: the dots ignore the year and the storefront switch. They start on, with every group shown. A
  // place and a building are never selected together.
  const [placesOn, setPlacesOn] = useState(true);
  const [placeGroup, setPlaceGroup] = useState<number | null>(null);
  const [selectedPlace, setSelectedPlace] = useState<PlaceSelection | null>(null);
  const places = usePlaces(meta.places, placesOn);
  const placeRows = places.rows;
  // Anything that selects a building, or nothing, closes the place: a click on a building or on empty ground, and
  // the address search.
  const handleSelect = useCallback((next: Selection | null) => {
    setSelection(next);
    setSelectedPlace(null);
    if (next !== null) setEverSelected(true);
  }, []);
  // A place closes the building. No place leaves the building as it is.
  const handleSelectPlace = useCallback((next: PlaceSelection | null) => {
    setSelectedPlace(next);
    if (next !== null) setSelection(null);
  }, []);
  // Switched off, the dots and the ring are gone, and the card with them.
  const handlePlacesOnChange = useCallback((next: boolean) => {
    setPlacesOn(next);
    if (!next) setSelectedPlace(null);
  }, []);
  // A place of another group than the one chosen has no dot on the map any more, so its card closes too.
  const handlePlaceGroupChange = useCallback(
    (next: number | null) => {
      setPlaceGroup(next);
      setSelectedPlace((current) => (current !== null && next !== null && placeRows?.[current.i]?.[2] !== next ? null : current));
    },
    [placeRows],
  );
  // The card needs the row, so it waits for the places to arrive; a place the rows do not have shows no card.
  const placeRow = selectedPlace === null ? undefined : placeRows?.[selectedPlace.i];
  // Overture puts many businesses of a building on one point, where the map can show and click only one of them. The
  // rows that share a point are found once per file, and the card steps through those of the chosen group.
  const stacks = useMemo(() => (placeRows ? placeStacks(placeRows) : null), [placeRows]);
  const placeStack = useMemo(() => {
    if (selectedPlace === null || !placeRows || !stacks) return null;
    const indices = stackOf(stacks, placeRows, selectedPlace.i, placeGroup);
    const position = indices.indexOf(selectedPlace.i);
    return position === -1 ? null : { position: position + 1, count: indices.length };
  }, [selectedPlace, placeRows, stacks, placeGroup]);
  // The next or the previous place of the spot, wrapping at the ends. It is the same point, so only the row index
  // changes: the map moves its ring and leaves the camera where it is.
  const handlePlaceStep = useCallback(
    (delta: 1 | -1) => {
      setSelectedPlace((current) => {
        if (current === null || !placeRows || !stacks) return current;
        const indices = stackOf(stacks, placeRows, current.i, placeGroup);
        const position = indices.indexOf(current.i);
        if (position === -1 || indices.length < 2) return current;
        const neighbour = indices[(position + delta + indices.length) % indices.length];
        return neighbour === undefined ? current : { ...current, i: neighbour };
      });
    },
    [placeRows, stacks, placeGroup],
  );
  // The picker scopes the strip and the summary to one neighborhood (a slug), or to the whole city (null). It never
  // follows the selection: a building found elsewhere leaves the scope as it is.
  const [scope, setScope] = useState<string | null>(null);
  // Each choice asks the map to show that area; the nonce makes choosing the same area again a new request.
  const [focusBounds, setFocusBounds] = useState<FocusBounds | null>(null);
  const handleScopeChange = useCallback(
    (next: string | null) => {
      setScope(next);
      const bbox = next === null ? meta.bbox : neighborhoods.find(({ slug }) => slug === next)?.bbox;
      if (bbox) setFocusBounds((previous) => ({ bbox, nonce: (previous?.nonce ?? 0) + 1 }));
    },
    [meta.bbox, neighborhoods],
  );
  const searchIndex = useSearchIndex();
  // The businesses of the selected building's neighborhood load on demand; the strip needs none of them.
  const { status: timelinesStatus, timelines, retry } = useTimelines(selection?.nb ?? null);
  const turnover = useMemo(
    () => turnoverFromNeighborhoods(neighborhoods, scope, storefrontOnly),
    [neighborhoods, scope, storefrontOnly],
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
        focusBounds={focusBounds}
        places={{ rows: places.rows, group: placeGroup, visible: placesOn }}
        selectedPlace={selectedPlace}
        onSelectPlace={handleSelectPlace}
      />
      <h1 className="app-title">What Changed Here</h1>
      <div className="top-left">
        <AddressSearch index={searchIndex} selectedId={selection?.id ?? null} onSelect={handleSelect} />
        <NeighborhoodPicker
          neighborhoods={neighborhoods}
          scope={scope}
          year={year}
          storefrontOnly={storefrontOnly}
          onChange={handleScopeChange}
        />
        {!everSelected && (
          <p className="map-hint" role="note" data-testid="map-hint">
            Click a building to see who was registered there.
          </p>
        )}
      </div>
      {meta.places !== undefined && (
        <PlaceChips
          groups={PLACE_GROUPS}
          activeGroup={placeGroup}
          onGroupChange={handlePlaceGroupChange}
          visible={placesOn}
          onVisibleChange={handlePlacesOnChange}
          status={places.status === 'idle' ? 'loading' : places.status}
          onRetry={places.retry}
        />
      )}
      <Legend
        year={year}
        area={meta.area}
        selectedId={selection?.id ?? null}
        storefrontOnly={storefrontOnly}
        onStorefrontOnlyChange={setStorefrontOnly}
      />
      <Credits registryAsOf={meta.registry_as_of} overtureRelease={meta.overture_release} />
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
        {selectedPlace !== null && placeRow !== undefined && (
          <PlaceCard
            // One card for all the places of a spot, so the button that was pressed keeps the focus while stepping.
            key={`${selectedPlace.cx},${selectedPlace.cy}`}
            row={placeRow}
            release={meta.overture_release}
            stack={placeStack}
            onStep={handlePlaceStep}
            onClose={() => setSelectedPlace(null)}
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
