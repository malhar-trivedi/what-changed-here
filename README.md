# What Changed Here
  
Historical records of business in San Francisco over the years laid out on map. For each year it shows history of business opened or closed. It is built by joining the city's business registry to Overture Maps buildings and places.

**Live site:** https://malhar-trivedi.github.io/what-changed-here/ 

![The map at Oracle Park in 2020: buildings colored by what changed, Overture places as dots, and the businesses registered at the selected building on the right](docs/screenshot.jpg)

## What you see

Drag the slider (or press play) and the buildings change color: teal where a business registered that year, coral where one closed, amber where both happened. Click a building to see the businesses registered there, with New and Closed badges; the strip under the slider counts registrations and closures per year. The neighborhood picker scopes the strip to one of 41 neighborhoods and the search box finds an address. The colored dots are Overture's current places: zoom in and click one for its address, phone and website.

## Why this idea

Google Maps and other maps are able to tell you which business are open now but it doesn't tell you what was here before. It uses Overture Maps and San Francisco's open business registry and combines them on a single map.  
    
Each lacks what the other has, and joined on the building they answer a question neither can alone: what changed on this block? That is useful to residents, local reporters, small-business advocates, and anyone deciding where to open a shop.

## How it works
`make bundle` joins about 292,000 registry rows to Overture buildings by point-in-footprint, else the nearest building within 15 m (98.0% of usable rows match: 286,200 registrations in 62,052 buildings). It links open businesses to Overture places only when the name matches closely, or less closely with an agreeing address, and writes a static bundle: vector tiles of the buildings, one timeline file per neighborhood, an address index, and the places. The web app (React, MapLibre) is a static site with no backend; a building click loads only its neighborhood's file. The first screen needs about 4 MB of tiles, plus 2.1 MB (compressed) for the dots.

## Decisions and trade-offs

- **Registrations, not openings.** The registry records registration and closure dates; the app says "registered", never "opened". Closures are recorded late: across the city 2014 to 2021 show 11,000 to 13,700 closures a year, 2022 to 2025 show 8,200 to 9,400, and 2026 only 4,404, so recent years under-count closures.
- **Storefront filter, on by default.** Landlords, unit-level registrations (suite and apartment numbers) and address-style names hide by default, with a switch to show everything (31.2% of Mission registrations are hidden). A positive NAICS filter was dropped: 62.7% of the Mission's rows have no NAICS code.
- **Matches are checked, not trusted.** A place link needs a name score of at least 0.95, or at least 0.85 with agreeing addresses (this dropped 143 of 2,091 Mission links). Building matches are checked against Overture address points: 81.4% confirmed on the Mission and 73.8% across the city.
- **The dots are today's places.** Phone numbers and websites exist only in Overture and are only trustworthy for businesses open now, so the dots ignore the slider (the card says so). The registry has no phone or website; only 6.9% of registry businesses link to an Overture place.
- **No web search to learn more about each business.** I tried it before deciding: a pilot on 60 businesses (40 without a type, 20 with a known type as controls) compared a Tavily web search with labeling a business from its registered name alone. The name alone labeled more of the untyped ones (27 of 40 against 18) and was right more often on the controls (13 of 17 against 9 of 10); where both answered, they agreed 15 of 15. A search can also only describe a business that still exists, and the slider is about the ones that do not: 9% of the untyped registrations from 2016 are still open, against 91% of those from 2026. Each lookup would also send a business name and street to a third party, for hundreds of thousands of rows. So the app shows only what the registry and Overture already say; web search would be the last step, for businesses that are still open. The pilot was a throwaway script and is not in this repo.
- **A static site that scales to the whole city.** 286,200 registrations do not fit one file, so buildings are PMTiles (29 MB, streamed with range requests) and timelines load per neighborhood.

## Cuts and rough edges

- 62% of the Mission's registrations have no business type (see the web-search decision above); a name-based labeling prototype was tried and left out.
- Address search only, no business-name search.
- Late closures are not corrected, and Overture's data problems are not cleaned (some landmarks are misplaced; places on one point are stepped through on the card, not separated).
- Overture release 2026-11-18.0 leaves public storage around 2027-01-17: the downloaded files are what the build uses; the release is recorded in the app.

## How it was built and checked

Used Claude Code to brainstorm plan and write code. Plan was broken down in milestones.  
After each milestone completion  a review and tests determined what needed to be fix. The important issues were triaged and fixed before moving to next milestone.  Behaviors were written test-first (more than 600 pipeline tests and more than 1,200 web tests, plus a contract check of the real bundle). The reviews and real-data checks found real problems the tests had missed: a failed tile file left a silently empty map; a call to a private MapLibre method would have killed the whole map if it vanished; real phone numbers were not in the format the contract assumed.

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

## Repository layout

`sql/`, `scripts/` the pipeline · `tests/` its tests · `web/` the app, with the data bundle in `web/public/data` · `.github/workflows/` the deploy workflow · `Makefile` the data and run commands · `docs/screenshot.jpg` the picture above · `data/` and `build/` are git-ignored inputs and work files.
