# Data bundle pipeline. Run from the repository root.
#   make bundle   join the snapshot in data/ and write the bundle of docs/bundle-contract.md into
#                 build/bundle/: meta.json, neighborhoods.json, search.json, timelines/<slug>.json,
#                 buildings.geojsonl and bridge.csv; bridge.csv gets its address_check column from
#                 data/<prefix>_addresses.parquet and leaves it empty when that file is missing
#   make tiles    turn build/bundle/buildings.geojsonl into build/bundle/buildings.pmtiles with
#                 tippecanoe (run make bundle first; make bundle deletes a stale pmtiles file)
#   make publish  copy the files the app serves (meta.json, neighborhoods.json, search.json,
#                 buildings.pmtiles, timelines/) into PUBLISH_DIR (default web/public/data), after
#                 deleting the old ones there; needs make bundle tiles first. This replaces the
#                 data the app is running on, so point PUBLISH_DIR elsewhere to try it out.
#   make extract  download the Overture buildings, places and addresses of the area into data/
#                 (needs the network; skips what data/ already holds for the release)
#   make test     run the pytest suite (needs pytest in the same Python)
# AREA is mission (the default, the small dev and test area) or san-francisco (the whole city); its
# input files are data/<prefix>_{buildings,places,addresses}.parquet (scripts/areas.py), and
# data/registry.csv for every area:  make bundle AREA=san-francisco
# PYTHON defaults to the project virtualenv, in this checkout or two levels up when run from a
# worktree under .worktrees/; override it with `make bundle PYTHON=/path/to/python`.
PYTHON ?= $(firstword $(wildcard .venv/bin/python ../../.venv/bin/python) python3)
AS_OF ?= 2026-12-14
OVERTURE_RELEASE ?= 2026-11-18.0
AREA ?= mission
BUNDLE_DIR ?= build/bundle
PUBLISH_DIR ?= web/public/data
TIPPECANOE ?= tippecanoe
# What the app loads from PUBLISH_DIR besides the timelines/ directory.
PUBLISHED_FILES = meta.json neighborhoods.json search.json buildings.pmtiles
# Files of the single-file layout that publish deletes from PUBLISH_DIR.
OLD_PUBLISHED_FILES = buildings.geojson timelines.json
# The file prefix of the area, from scripts/areas.py (expanded only where it is used).
AREA_PREFIX = $(shell $(PYTHON) scripts/areas.py $(AREA))

.PHONY: bundle tiles publish extract test

bundle:
	$(PYTHON) scripts/join.py --data-dir data --db build/work.duckdb --as-of $(AS_OF) --area $(AREA)
	$(PYTHON) scripts/bundle.py --db build/work.duckdb --out $(BUNDLE_DIR) --as-of $(AS_OF) --overture-release $(OVERTURE_RELEASE) --area $(AREA) --addresses data/$(AREA_PREFIX)_addresses.parquet

# Zooms 11 to 16 with no feature dropped, so every building is in the tiles (bundle contract).
# --no-tiny-polygon-reduction matters: without it tippecanoe merges the smallest buildings away at
# the low zooms (13 of the 5,385 Mission buildings at zoom 11).
tiles:
	@command -v $(TIPPECANOE) >/dev/null 2>&1 || { echo "make tiles: $(TIPPECANOE) not found; install tippecanoe (brew install tippecanoe) or run make tiles TIPPECANOE=/path/to/tippecanoe" >&2; exit 1; }
	@test -f $(BUNDLE_DIR)/buildings.geojsonl || { echo "make tiles: $(BUNDLE_DIR)/buildings.geojsonl not found; run make bundle first" >&2; exit 1; }
	$(TIPPECANOE) -o $(BUNDLE_DIR)/buildings.pmtiles -l buildings -Z11 -z16 --no-feature-limit --no-tile-size-limit --no-tiny-polygon-reduction --force -q $(BUNDLE_DIR)/buildings.geojsonl

publish:
	@for name in $(PUBLISHED_FILES) timelines; do \
	  test -e $(BUNDLE_DIR)/$$name || { echo "make publish: $(BUNDLE_DIR)/$$name not found; run make bundle tiles first" >&2; exit 1; }; \
	done
	mkdir -p $(PUBLISH_DIR)
	rm -rf $(PUBLISH_DIR)/timelines
	rm -f $(addprefix $(PUBLISH_DIR)/,$(PUBLISHED_FILES) $(OLD_PUBLISHED_FILES))
	cp $(addprefix $(BUNDLE_DIR)/,$(PUBLISHED_FILES)) $(PUBLISH_DIR)/
	cp -R $(BUNDLE_DIR)/timelines $(PUBLISH_DIR)/timelines

# The overturemaps command is looked up on PATH: put the directory of $(PYTHON) first on it.
extract:
	PATH="$(abspath $(dir $(PYTHON))):$$PATH" $(PYTHON) scripts/extract_overture.py --area $(AREA) --release $(OVERTURE_RELEASE)

test:
	$(PYTHON) -m pytest tests -q
