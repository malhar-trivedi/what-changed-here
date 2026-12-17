"""Builders for small synthetic Mission datasets, and a runner for the whole pipeline.

A synthetic dataset has the same three input files as the real snapshot (registry.csv and the
<prefix>_buildings.parquet and <prefix>_places.parquet of an area, the Mission by default), with
only the columns the pipeline reads.
"""
import csv
import json
from datetime import date
from pathlib import Path

import duckdb

import bundle
import join
from areas import get_area

MISSION = get_area("mission")
AS_OF = date(2026, 12, 14)
OVERTURE_RELEASE = "2026-11-18.0"

REGISTRY_COLUMNS = [
    "uniqueid", "ownership_name", "dba_name", "full_business_address", "business_zip",
    "self_reported_naics_code", "lic_code_description", "administratively_closed",
    "location_start_date", "location_end_date", "location", "neighborhoods_analysis_boundaries",
    "business_corridor",
]
ADMIN_CLOSED_FLAG = "***Administratively Closed"

# Building squares sit on a 0.001 degree grid inside the Mission bbox. A building is 0.0002
# degrees wide, roughly 17 m by 22 m, so a registry point at its center is well inside it.
BASE_LON, BASE_LAT = -122.4200, 37.7600
GRID_STEP = 0.001
SIZE = 0.0002


def cell(col, row):
    """Lower-left corner (lon, lat) of the building square in grid cell (col, row)."""
    return BASE_LON + col * GRID_STEP, BASE_LAT + row * GRID_STEP


def center(col, row):
    lon, lat = cell(col, row)
    return lon + SIZE / 2, lat + SIZE / 2


def square_wkt(lon, lat, size=SIZE):
    return (
        f"POLYGON(({lon} {lat},{lon + size} {lat},{lon + size} {lat + size},"
        f"{lon} {lat + size},{lon} {lat}))"
    )


def iso(day):
    """Registry timestamp as published by DataSF, from a YYYY-MM-DD string."""
    return None if day is None else f"{day}T00:00:00.000"


def registry_row(uniqueid, at, dba="Some Shop", owner="Some Owner", address="100 Valencia St",
                 start="2018-05-01", end=None, admin_closed=False, hood="Mission", naics=None,
                 lic=None, location="from_at", corridor=None):
    """One registry row. `at` is a (lon, lat) pair; `location` overrides the WKT (or None).

    `naics` is self_reported_naics_code, `lic` is lic_code_description and `corridor` is
    business_corridor.
    """
    wkt = f"POINT ({at[0]} {at[1]})" if location == "from_at" else location
    return {
        "uniqueid": uniqueid,
        "ownership_name": owner,
        "dba_name": dba,
        "full_business_address": address,
        "business_zip": "94110",
        "self_reported_naics_code": naics,
        "lic_code_description": lic,
        "administratively_closed": ADMIN_CLOSED_FLAG if admin_closed else None,
        "location_start_date": iso(start),
        "location_end_date": iso(end),
        "location": wkt,
        "neighborhoods_analysis_boundaries": hood,
        "business_corridor": corridor,
    }


def place_row(place_id, at, name, category="cafe", status="open", address="x", *,
              confidence=0.9, locality=None, taxonomy=None, phones=None, websites=None):
    """One Overture place. `address` is the freeform text of its first address (None for none).

    The default address "x" agrees with no registry address. The place link checks keep a link
    scoring under 0.95 only when the addresses agree, so a test whose name pair scores under 0.95
    must pass an explicit `address=` that agrees with the registry row's address.

    The keyword arguments are what places.json reads: `locality` of the first address,
    `taxonomy` as (primary, hierarchy) or None, and the lists `phones` and `websites` (None
    for none).
    """
    return {"id": place_id, "at": at, "name": name, "category": category, "status": status,
            "address": address, "confidence": confidence, "locality": locality,
            "taxonomy": taxonomy, "phones": phones, "websites": websites}


def write_addresses(path, points):
    """Write a parquet file shaped like the Overture addresses theme (the columns the check reads
    plus unit). `points` is [(number, street, (lon, lat))], each optionally followed by a unit."""
    con = duckdb.connect()
    con.execute("LOAD spatial")
    con.execute("CREATE TABLE a (id VARCHAR, street VARCHAR, number VARCHAR, unit VARCHAR, "
                "wkt VARCHAR)")
    for index, (number, street, (lon, lat), *unit) in enumerate(points):
        con.execute("INSERT INTO a VALUES (?, ?, ?, ?, ?)",
                    [f"a{index}", street, number, unit[0] if unit else None,
                     f"POINT ({lon} {lat})"])
    con.execute("COPY (SELECT id, street, number, unit, ST_GeomFromText(wkt) AS geometry "
                "FROM a ORDER BY id) TO ? (FORMAT parquet)", [str(path)])
    con.close()


def write_dataset(data_dir, registry, buildings, places=(), area=MISSION):
    """Write registry.csv and the two parquet files of `area`. `buildings` maps id -> WKT."""
    data_dir = Path(data_dir)
    data_dir.mkdir(parents=True, exist_ok=True)

    with open(data_dir / "registry.csv", "w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=REGISTRY_COLUMNS)
        writer.writeheader()
        writer.writerows(registry)

    con = duckdb.connect()
    con.execute("LOAD spatial")
    con.execute("CREATE TABLE b (id VARCHAR, wkt VARCHAR)")
    for building_id, wkt in buildings.items():
        con.execute("INSERT INTO b VALUES (?, ?)", [building_id, wkt])
    con.execute(
        "COPY (SELECT id, ST_GeomFromText(wkt) AS geometry FROM b ORDER BY id) "
        "TO ? (FORMAT parquet)", [str(area.data_file(data_dir, "buildings"))],
    )

    write_places(area.data_file(data_dir, "places"), places, con)
    con.close()


def write_places(path, places, con=None):
    """Write a parquet file shaped like the Overture places theme (the columns the pipeline reads).

    `places` are `place_row` dicts. Pass `con` (a DuckDB connection with spatial loaded) to reuse
    one; it is left open.
    """
    own = con is None
    if own:
        con = duckdb.connect()
        con.execute("LOAD spatial")
    con.execute(
        "CREATE OR REPLACE TABLE p (id VARCHAR, wkt VARCHAR, name VARCHAR, category VARCHAR, "
        "status VARCHAR, address VARCHAR, confidence DOUBLE, locality VARCHAR, "
        "tax_primary VARCHAR, tax_hierarchy VARCHAR[], tax_missing BOOLEAN, phones VARCHAR[], "
        "websites VARCHAR[])"
    )
    # DuckDB writes a zero-row parquet file without the geometry type, which then reads back as a
    # BLOB. Real snapshots are never empty, so a placeholder far from the Mission stands in.
    places = list(places) or [place_row("far_away", (-122.5, 37.5), "Far Away Place")]
    for place in places:
        lon, lat = place["at"]
        primary, hierarchy = place["taxonomy"] or (None, None)
        con.execute(
            "INSERT INTO p VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [place["id"], f"POINT ({lon} {lat})", place["name"], place["category"], place["status"],
             place["address"], place["confidence"], place["locality"], primary, hierarchy,
             place["taxonomy"] is None, place["phones"], place["websites"]],
        )
    con.execute(
        """COPY (
             SELECT id, ST_GeomFromText(wkt) AS geometry, confidence,
                    {'primary': name} AS names, status AS operating_status,
                    category AS basic_category,
                    [{'freeform': address, 'locality': locality}] AS addresses,
                    CASE WHEN tax_missing THEN NULL
                         ELSE {'primary': tax_primary, 'hierarchy': tax_hierarchy} END AS taxonomy,
                    phones, websites
             FROM p ORDER BY id
           ) TO ? (FORMAT parquet)""", [str(path)],
    )
    if own:
        con.close()


def run_join(workdir, registry, buildings, places=(), as_of=AS_OF, area=MISSION):
    """Write a synthetic dataset under `workdir` and run the join step. Returns the DuckDB path."""
    workdir = Path(workdir)
    write_dataset(workdir / "data", registry, buildings, places, area)
    join.run(workdir / "data", workdir / "work.duckdb", as_of, area)
    return workdir / "work.duckdb"


def run_pipeline(workdir, registry, buildings, places=(), as_of=AS_OF, area=MISSION):
    """Run join then bundle on a synthetic dataset, places.json included. Returns the bundle
    directory."""
    workdir = Path(workdir)
    db_path = run_join(workdir, registry, buildings, places, as_of, area)
    out_dir = workdir / "bundle"
    bundle.build(db_path, out_dir, as_of, OVERTURE_RELEASE, area=area,
                 places=area.data_file(workdir / "data", "places"))
    return out_dir


def read_bundle(out_dir):
    """Parse the bundle files of the whole-city layout into one dict.

    `places` is the rows of places.json, None when the bundle has none. `features` are the lines
    of buildings.geojsonl, `timeline_files` maps each slug to its
    timelines/<slug>.json mapping and `timelines` merges those mappings into one {building id:
    tenants} (a building id in two files is an error).
    """
    out_dir = Path(out_dir)
    with open(out_dir / "bridge.csv", newline="", encoding="utf-8") as handle:
        bridge = list(csv.DictReader(handle))

    def load(name):
        return json.loads((out_dir / name).read_text(encoding="utf-8"))

    timeline_files = {path.stem: json.loads(path.read_text(encoding="utf-8"))
                      for path in sorted((out_dir / "timelines").glob("*.json"))}
    timelines = {}
    for slug, mapping in timeline_files.items():
        assert not set(timelines) & set(mapping), f"{slug}.json repeats a building id"
        timelines.update(mapping)
    lines = (out_dir / "buildings.geojsonl").read_text(encoding="utf-8").splitlines()
    return {
        "meta": load("meta.json"),
        "neighborhoods": load("neighborhoods.json"),
        "search": load("search.json"),
        "places": load("places.json") if (out_dir / "places.json").exists() else None,
        "features": [json.loads(line) for line in lines],
        "timeline_files": timeline_files,
        "timelines": timelines,
        "bridge": bridge,
    }


def props_by_id(parsed):
    return {f["properties"]["id"]: f["properties"] for f in parsed["features"]}


def codes(props, first=2014, last=2026):
    """The year codes of one feature as a {year: code} dict."""
    return {y: props[f"y{y}"] for y in range(first, last + 1)}
