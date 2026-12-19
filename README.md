# What Changed Here

A map of San Francisco where a year slider (2014 to 2026) shows, building by building, which businesses were registered and which closed, built by joining the city's business registry to Overture Maps buildings and places.

**Live site:** https://malhar-trivedi.github.io/what-changed-here/ · **Repo:** this one · **Detailed notes:** [`docs/STATUS.md`](docs/STATUS.md)

![The map at Oracle Park in 2020: buildings colored by what changed, Overture places as dots, and the businesses registered at the selected building on the right](docs/screenshot.jpg)

## What you see

Drag the slider (or press play) and the buildings change color: teal where a business registered that year, coral where one closed, amber where both happened. Click a building to see the businesses registered there, with New and Closed badges; the strip under the slider counts registrations and closures per year. The neighborhood picker scopes the strip to one of 41 neighborhoods and the search box finds an address. The colored dots are Overture's current places: zoom in and click one for its address, phone and website.

## Why this idea

Overture Maps gives the physical city (buildings, places, addresses) as a snapshot. San Francisco's open business registry gives time: when each business registered and when it closed, with an address. Each lacks what the other has, and joined on the building they answer a question neither can alone: what changed on this block? That is useful to residents, local reporters, small-business advocates, and anyone deciding where to open a shop. It was also an idea I could test before building it ([`results/results.md`](results/results.md)): on the Mission, 98.9% of registry rows land in an Overture building, but the registry's history is only reliable from about 2013, so the slider starts in 2014. This is a view of recent change, not a history of decades.

## How it works

`make bundle` joins about 292,000 registry rows to Overture buildings by point-in-footprint, else the nearest building within 15 m (98.0% of usable rows match: 286,200 registrations in 62,052 buildings). It links open businesses to Overture places only when the name matches closely, or less closely with an agreeing address, and writes a static bundle: vector tiles of the buildings, one timeline file per neighborhood, an address index, and the places. The web app (React, MapLibre) is a static site with no backend; a building click loads only its neighborhood's file. The first screen needs about 4 MB of tiles, plus 2.1 MB (compressed) for the dots. The bundle contract is in [`docs/bundle-contract.md`](docs/bundle-contract.md).

## Decisions and trade-offs

- **Registrations, not openings.** The registry records registration and closure dates; the app says "registered", never "opened". Closures are recorded late: across the city 2014 to 2021 show 11,000 to 13,700 closures a year, 2022 to 2025 show 8,200 to 9,400, and 2026 only 4,404, so recent years under-count closures.
- **Storefront filter, on by default.** Landlords, unit-level registrations (suite and apartment numbers) and address-style names hide by default, with a switch to show everything (31.2% of Mission registrations are hidden). A positive NAICS filter was dropped: 62.7% of the Mission's rows have no NAICS code.
- **Matches are checked, not trusted.** A place link needs a name score of at least 0.95, or at least 0.85 with agreeing addresses (this dropped 143 of 2,091 Mission links). Building matches are checked against Overture address points: 81.4% confirmed on the Mission and 73.8% across the city ([`docs/match-quality.md`](docs/match-quality.md)).
- **The dots are today's places.** Phone numbers and websites exist only in Overture and are only trustworthy for businesses open now, so the dots ignore the slider (the card says so). The registry has no phone or website; only 6.9% of registry businesses link to an Overture place.
- **A static site that scales to the whole city.** 286,200 registrations do not fit one file, so buildings are PMTiles (29 MB, streamed with range requests) and timelines load per neighborhood.

## Cuts and rough edges

- No phone layout: desktop only. On windows narrower than 1,104 px and shorter than about 690 px, the opening hint covers the top of the legend until the first building is selected.
- The app does not yet say on screen that the registry is reliable only from about 2013 and that closures are recorded late; this README and the notes do.
- 62% of the Mission's registrations have no business type; a name-based labeling prototype exists but is not shipped.
- Address search only, no business-name search.
- Late closures are not corrected, and Overture's data problems are not cleaned (some landmarks are misplaced; places on one point are stepped through on the card, not separated).
- Overture release 2026-11-18.0 leaves public storage around 2027-01-17: the downloaded files are what the build uses; the release is recorded in the app.

## How it was built and checked

Built with Claude Code: a plan per milestone ([`docs/plan*.md`](docs)), then for each task a fresh implementer and a fresh reviewer, and at the end of a milestone a whole-branch review with a fix-and-re-review loop. Behaviors were written test-first (more than 600 pipeline tests and more than 1,200 web tests, plus a contract check of the real bundle). The reviews and real-data checks found real problems the tests had missed: a failed tile file left a silently empty map; a call to a private MapLibre method would have killed the whole map if it vanished; real phone numbers were not in the format the contract assumed. The decisions and what testing found are in [`docs/STATUS.md`](docs/STATUS.md).

## Run it

```
cd web && npm ci && cd ..
make web            # builds the app and serves http://localhost:4173
```

The built data bundle is committed in `web/public/data`, so nothing else is needed to run the site. Node 24.

## Rebuild the data from scratch

Needs Python 3.13 and [tippecanoe](https://github.com/felt/tippecanoe) (`brew install tippecanoe`). DuckDB's spatial extension is installed once with the second line below.

```
python3.13 -m venv .venv && .venv/bin/pip install -r requirements.txt      # duckdb, the overturemaps client, pytest
.venv/bin/python -c "import duckdb; duckdb.connect().execute('INSTALL spatial')"
make registry                                   # DataSF registered business locations -> data/registry.csv
make extract AREA=san-francisco                 # Overture buildings, places, addresses -> data/sf_*.parquet
make bundle tiles publish AREA=san-francisco    # join, tiles, copy into web/public/data
make test
```

`AREA=mission` (the default) builds the small Mission test area in seconds. Run from the same inputs (the 2026-12-14 registry snapshot and Overture release 2026-11-18.0 in `data/`) with tippecanoe 2.79.0, the city build reproduces the committed bundle byte for byte; a fresh `make registry` downloads newer data, so its bundle will differ.

## Deploy

The workflow in [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) builds `web/` and publishes it to GitHub Pages. The repository must be public on a free GitHub plan. In the repository settings open Pages and set the source to GitHub Actions before the first push, or the first run fails and has to be re-run. The base path comes from the repository name; a repository named `<user>.github.io` or a custom domain needs `VITE_BASE: /` in the workflow instead.

Another host works if it serves HTTP range requests (the map reads the tiles file in pieces) and accepts files of about 30 MB: build with `cd web && npm ci && npm run build` and publish `web/dist`. Cloudflare Pages' 25 MiB file limit is too small for the tiles file, and a plain static server such as `python -m http.server` ignores range requests.

## Data and attribution

- Business registrations: [DataSF, Registered Business Locations](https://data.sfgov.org/Economy-and-Community/Registered-Business-Locations-San-Francisco/g8m3-pdis) (public domain), snapshot of 2026-12-14. Sole proprietors are registered under a person's name; the registry is public and is shown as published.
- Buildings, places and addresses: [Overture Maps Foundation](https://overturemaps.org), release 2026-11-18.0. Overture includes OpenStreetMap data, © OpenStreetMap contributors, available under the ODbL.
- Basemap: [OpenFreeMap](https://openfreemap.org), © OpenMapTiles, © OpenStreetMap contributors.
- The bridge file linking each registry id to its Overture building and place ids is published with the site: `web/public/data/bridge.csv` ([contract](docs/bundle-contract.md)). It holds ids and match details only, no names.

## Repository layout

`sql/`, `scripts/` the pipeline · `tests/` its tests · `web/` the app, with the bundle in `web/public/data` · `docs/` plans, the bundle contract, the match-quality report, status notes · `results/`, `feasibility.sql`, `run.py` the feasibility check that set the scope · `Makefile` the data and run commands · `data/` and `build/` are git-ignored inputs and work files.
