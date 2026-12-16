# Data bundle pipeline. Run from the repository root.
#   make bundle   join the snapshot in data/ and write build/bundle/{meta.json,buildings.geojson,
#                 timelines.json,bridge.csv}; bridge.csv gets its address_check column from
#                 data/<prefix>_addresses.parquet and leaves it empty when that file is missing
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
# The file prefix of the area, from scripts/areas.py (expanded only where it is used).
AREA_PREFIX = $(shell $(PYTHON) scripts/areas.py $(AREA))

.PHONY: bundle extract test

bundle:
	$(PYTHON) scripts/join.py --data-dir data --db build/work.duckdb --as-of $(AS_OF) --area $(AREA)
	$(PYTHON) scripts/bundle.py --db build/work.duckdb --out build/bundle --as-of $(AS_OF) --overture-release $(OVERTURE_RELEASE) --area $(AREA) --addresses data/$(AREA_PREFIX)_addresses.parquet

# The overturemaps command is looked up on PATH: put the directory of $(PYTHON) first on it.
extract:
	PATH="$(abspath $(dir $(PYTHON))):$$PATH" $(PYTHON) scripts/extract_overture.py --area $(AREA) --release $(OVERTURE_RELEASE)

test:
	$(PYTHON) -m pytest tests -q
