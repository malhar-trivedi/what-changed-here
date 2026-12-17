"""Join the registry snapshot of an area to the Overture buildings and places.

Runs sql/01_registry.sql, sql/02_join.sql and sql/03_tenants.sql in a DuckDB file and leaves the
tables registry, scope (the registry rows inside the area's bounding box), buildings, places,
reg_building, reg_place and tenants in it. The place link check of 02_join.sql calls
scripts/addresses.py, registered as the SQL function addresses_agree. An area (scripts/areas.py)
sets the bounding box and the input files data/<prefix>_buildings.parquet and
data/<prefix>_places.parquet; the registry is data/registry.csv for every area.

    python scripts/join.py --data-dir data --db build/work.duckdb --as-of 2026-12-14 \\
        [--area mission|san-francisco]
"""
import argparse
import sys
from datetime import date
from pathlib import Path

import duckdb

from addresses import addresses_agree
from areas import AREAS, DEFAULT_AREA, get_area

SQL_DIR = Path(__file__).resolve().parent.parent / "sql"
SQL_FILES = ["01_registry.sql", "02_join.sql", "03_tenants.sql"]


def run(data_dir, db_path, as_of, area):
    """Build the join tables in `db_path` from the snapshot files in `data_dir`, for `area`."""
    data_dir, db_path = Path(data_dir), Path(db_path)
    xmin, ymin, xmax, ymax = area.bbox
    params = {
        "as_of": as_of,
        "registry_csv": str(data_dir / "registry.csv"),
        "buildings_parquet": str(area.data_file(data_dir, "buildings")),
        "places_parquet": str(area.data_file(data_dir, "places")),
        "xmin": xmin, "ymin": ymin, "xmax": xmax, "ymax": ymax,
    }
    db_path.parent.mkdir(parents=True, exist_ok=True)
    con = duckdb.connect(str(db_path))
    try:
        con.execute("LOAD spatial")
        # "special" null handling: a place without an address reaches the function as None
        # (and never agrees) instead of making the whole result null.
        con.create_function("addresses_agree", addresses_agree, ["VARCHAR", "VARCHAR"], "BOOLEAN",
                            null_handling="special")
        for name in SQL_FILES:
            for statement in con.extract_statements((SQL_DIR / name).read_text(encoding="utf-8")):
                con.execute(statement, {key: params[key] for key in statement.named_parameters})
    finally:
        con.close()


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--data-dir", type=Path, required=True)
    parser.add_argument("--db", type=Path, required=True)
    parser.add_argument("--as-of", type=date.fromisoformat, required=True,
                        help="registry download date, YYYY-MM-DD")
    parser.add_argument("--area", choices=list(AREAS), default=DEFAULT_AREA)
    args = parser.parse_args(argv)
    run(args.data_dir, args.db, args.as_of, get_area(args.area))
    return 0


if __name__ == "__main__":
    sys.exit(main())
