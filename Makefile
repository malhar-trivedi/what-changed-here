# Data bundle pipeline. Run from the repository root.
#   make bundle   join the snapshot in data/ and write build/bundle/{meta.json,buildings.geojson,
#                 timelines.json,bridge.csv}; bridge.csv gets its address_check column from
#                 data/mission_addresses.parquet and leaves it empty when that file is missing
#   make test     run the pytest suite (needs pytest in the same Python)
# PYTHON defaults to the project virtualenv, in this checkout or two levels up when run from a
# worktree under .worktrees/; override it with `make bundle PYTHON=/path/to/python`.
PYTHON ?= $(firstword $(wildcard .venv/bin/python ../../.venv/bin/python) python3)
AS_OF ?= 2026-12-14
OVERTURE_RELEASE ?= 2026-11-18.0

.PHONY: bundle test

bundle:
	$(PYTHON) scripts/join.py --data-dir data --db build/work.duckdb --as-of $(AS_OF)
	$(PYTHON) scripts/bundle.py --db build/work.duckdb --out build/bundle --as-of $(AS_OF) --overture-release $(OVERTURE_RELEASE) --addresses data/mission_addresses.parquet

test:
	$(PYTHON) -m pytest tests -q
