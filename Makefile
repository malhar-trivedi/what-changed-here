# Data bundle pipeline. Run from the repository root.
#   make bundle   join the snapshot in data/ and write the bundle of docs/bundle-contract.md into
#                 build/bundle/: meta.json, neighborhoods.json, search.json, places.json,
#                 timelines/<slug>.json, buildings.geojsonl and bridge.csv; places.json is made
#                 from data/<prefix>_places.parquet (the join needs that file anyway); bridge.csv
#                 gets its address_check column from data/<prefix>_addresses.parquet and leaves
#                 it empty when that file is missing
#   make tiles    turn build/bundle/buildings.geojsonl into build/bundle/buildings.pmtiles with
#                 tippecanoe (run make bundle first; make bundle deletes a stale pmtiles file)
#   make publish  copy the files the app serves (meta.json, neighborhoods.json, search.json,
#                 places.json, buildings.pmtiles, bridge.csv, timelines/) into PUBLISH_DIR
#                 (default web/public/data), after deleting the old ones there; needs make bundle
#                 tiles first. This replaces the data the app is running on, so point PUBLISH_DIR
#                 elsewhere to try it out. It refuses to put one area over another (the Mission
#                 over the city, say), because the default AREA is the small one; make publish
#                 ALLOW_AREA_CHANGE=1 overrides.
#   make registry download the DataSF registry (Registered Business Locations, g8m3-pdis, about
#                 150 MB) to data/registry.csv with curl (needs the network); it refuses when that
#                 file exists, REGISTRY_FORCE=1 downloads it again, REGISTRY_URL changes the address
#   make extract  download the Overture buildings, places and addresses of the area into data/
#                 (needs the network; skips what data/ already holds for the release)
#   make web      build the web app into web/dist and serve it at http://localhost:4173 until
#                 you press Ctrl-C (WEB_PORT=5000 changes the port); needs npm ci in web/ once and
#                 the data in web/public/data (make bundle tiles publish); the preview server
#                 answers the range requests the map tiles need, a plain static server does not
#   make test     run the pytest suite (needs pytest in the same Python)
# AREA is mission (the default, the small dev and test area) or san-francisco (the whole city); its
# input files are data/<prefix>_{buildings,places,addresses}.parquet (scripts/areas.py), and
# data/registry.csv for every area:  make bundle AREA=san-francisco
# The input data: make registry fetches the registry, make extract the Overture files. What make
# does not install: the Python packages (pip install -r requirements.txt, which has duckdb and the
# overturemaps client for make extract) and tippecanoe, a system dependency for make tiles
# (brew install tippecanoe).
# PYTHON defaults to the project virtualenv, in this checkout or two levels up when run from a
# worktree under .worktrees/; override it with `make bundle PYTHON=/path/to/python`.
PYTHON ?= $(firstword $(wildcard .venv/bin/python ../../.venv/bin/python) python3)
AS_OF ?= 2026-12-14
OVERTURE_RELEASE ?= 2026-11-18.0
AREA ?= mission
BUNDLE_DIR ?= build/bundle
PUBLISH_DIR ?= web/public/data
TIPPECANOE ?= tippecanoe
WEB_PORT ?= 4173
# Set to 1 to let make publish replace the area in PUBLISH_DIR with another one.
ALLOW_AREA_CHANGE ?=
# The DataSF export of the Registered Business Locations (a CSV), which make registry downloads.
REGISTRY_URL ?= https://data.sfgov.org/api/views/g8m3-pdis/rows.csv?accessType=DOWNLOAD
# Set to 1 to let make registry replace a data/registry.csv that is already there.
REGISTRY_FORCE ?=
# What the app loads from PUBLISH_DIR besides the timelines/ directory, and the bridge file the
# credits link to.
PUBLISHED_FILES = meta.json neighborhoods.json search.json places.json buildings.pmtiles bridge.csv
# Files of the single-file layout that publish deletes from PUBLISH_DIR.
OLD_PUBLISHED_FILES = buildings.geojson timelines.json
# The file prefix of the area, from scripts/areas.py (expanded only where it is used).
AREA_PREFIX = $(shell $(PYTHON) scripts/areas.py $(AREA))
# Prints the area a meta.json (its first argument) is for; nothing when it is missing, unreadable or has none.
META_AREA = $(PYTHON) -c 'import json, sys; print(json.load(open(sys.argv[1])).get("area") or "")' 2>/dev/null

# Nothing here declares prerequisites, so make -j bundle tiles publish would start them all at once.
.NOTPARALLEL:

.PHONY: bundle tiles publish registry extract web test

bundle:
	$(PYTHON) scripts/join.py --data-dir data --db build/work.duckdb --as-of $(AS_OF) --area $(AREA)
	$(PYTHON) scripts/bundle.py --db build/work.duckdb --out $(BUNDLE_DIR) --as-of $(AS_OF) --overture-release $(OVERTURE_RELEASE) --area $(AREA) --addresses data/$(AREA_PREFIX)_addresses.parquet --places data/$(AREA_PREFIX)_places.parquet

# Zooms 11 to 16 with no feature dropped, so every building is in the tiles (bundle contract).
# --no-tiny-polygon-reduction matters: without it tippecanoe merges the smallest buildings away at
# the low zooms (13 of the 5,385 Mission buildings at zoom 11).
tiles:
	@command -v $(TIPPECANOE) >/dev/null 2>&1 || { echo "make tiles: $(TIPPECANOE) not found; install tippecanoe (brew install tippecanoe) or run make tiles TIPPECANOE=/path/to/tippecanoe" >&2; exit 1; }
	@test -f $(BUNDLE_DIR)/buildings.geojsonl || { echo "make tiles: $(BUNDLE_DIR)/buildings.geojsonl not found; run make bundle first" >&2; exit 1; }
	$(TIPPECANOE) -o $(BUNDLE_DIR)/buildings.pmtiles -l buildings -Z11 -z16 --no-feature-limit --no-tile-size-limit --no-tiny-polygon-reduction --force -q $(BUNDLE_DIR)/buildings.geojsonl

publish:
	@for name in $(PUBLISHED_FILES) timelines; do \
	  test -e "$(BUNDLE_DIR)/$$name" || { echo "make publish: $(BUNDLE_DIR)/$$name not found; run make bundle tiles first" >&2; exit 1; }; \
	done
	@new=$$($(META_AREA) "$(BUNDLE_DIR)/meta.json"); \
	old=$$($(META_AREA) "$(PUBLISH_DIR)/meta.json"); \
	if [ -n "$$old" ] && [ "$$old" != "$$new" ] && [ "$(ALLOW_AREA_CHANGE)" != 1 ]; then \
	  echo "make publish: $(PUBLISH_DIR) holds the area $$old but $(BUNDLE_DIR) holds $${new:-no area}; publishing would replace the data the app runs on. To do it anyway: make publish ALLOW_AREA_CHANGE=1" >&2; exit 1; \
	fi; \
	echo "make publish: publishing the area $${new:-(none named)} to $(PUBLISH_DIR)"
	mkdir -p "$(PUBLISH_DIR)"
	rm -rf "$(PUBLISH_DIR)/timelines"
	@for name in $(PUBLISHED_FILES) $(OLD_PUBLISHED_FILES); do rm -f "$(PUBLISH_DIR)/$$name"; done
	@for name in $(PUBLISHED_FILES); do cp "$(BUNDLE_DIR)/$$name" "$(PUBLISH_DIR)/$$name"; done
	cp -R "$(BUNDLE_DIR)/timelines" "$(PUBLISH_DIR)/timelines"

# data/registry.csv is the input of make bundle for every area. A download that stops half way leaves a
# partial file, which this then refuses to replace: use REGISTRY_FORCE=1 to fetch it again.
registry:
	@if [ -e data/registry.csv ] && [ "$(REGISTRY_FORCE)" != 1 ]; then \
	  echo "make registry: data/registry.csv already exists and nothing was downloaded. To download it again and replace it: make registry REGISTRY_FORCE=1" >&2; exit 1; \
	fi
	mkdir -p data
	curl -fL -o data/registry.csv "$(REGISTRY_URL)"

# The overturemaps command is looked up on PATH: put the directory of $(PYTHON) first on it.
extract:
	PATH="$(abspath $(dir $(PYTHON))):$$PATH" $(PYTHON) scripts/extract_overture.py --area $(AREA) --release $(OVERTURE_RELEASE)

# Builds into web/dist, then serves that folder; the server runs until it is stopped. A server already
# running on the port makes the second step fail, so stop it first or pick another WEB_PORT.
web:
	@test -d web/node_modules || { echo "make web: web/node_modules not found; run: cd web && npm ci" >&2; exit 1; }
	cd web && npm run build
	cd web && npm run preview -- --port $(WEB_PORT)

test:
	$(PYTHON) -m pytest tests -q
