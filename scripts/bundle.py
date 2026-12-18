"""Write the data bundle (docs/bundle-contract.md) from the tables left by scripts/join.py.

    python scripts/bundle.py --db build/work.duckdb --out build/bundle \\
        --as-of 2026-12-14 --overture-release 2026-11-18.0 \\
        --addresses data/mission_addresses.parquet --places data/mission_places.parquet \\
        [--area mission|san-francisco]

`--area` (default mission) is the area scripts/join.py was run for; it names the area in meta.json.

Writes the whole-city layout of docs/bundle-contract.md into the output directory: meta.json,
neighborhoods.json, timelines/<slug>.json (one file per neighborhood), search.json, places.json
(the Overture places as map dots, from the `--places` parquet file; scripts/places.py has the
rules), buildings.geojsonl (the input of `make tiles`, which builds buildings.pmtiles from it) and
bridge.csv. The old buildings.geojson and timelines.json are no longer written, and a copy left
by an earlier run is deleted, as is a buildings.pmtiles that no longer matches the new
buildings.geojsonl. The layout rules (slugs, neighborhoods, search labels, summaries) are in
scripts/layout.py.

The output depends only on the database, the addresses file and the arguments, so repeated runs
give identical bytes. Without the addresses file bridge.csv is still written, with an empty
address_check column (scripts/address_check.py). Without `--places` there is no places.json and
no `places` entry in meta.json (a bundle without places has no places layer in the app); a
places.json left by an earlier run is deleted. The run fails, writing nothing, when two
neighborhood names share a slug, when a building's tenants have no neighborhood name or when the
`--places` file is missing.
"""
import argparse
import csv
import json
import shutil
import sys
from collections import defaultdict
from datetime import date
from pathlib import Path

import duckdb

from address_check import address_check_rows, load_address_points
from areas import AREAS, DEFAULT_AREA, get_area
from layout import (
    bbox_center, building_neighborhood, geometry_bbox, merge_bboxes, neighborhood_summaries,
    search_rows, slug_table, tile_feature,
)
from places import GROUP_LABELS, MIN_CONFIDENCE, place_rows

FIRST_YEAR = 2014
CLOSED_UNKNOWN = "closed_unknown"
BRIDGE_COLUMNS = ["uniqueid", "building_gers_id", "place_gers_id", "match_method", "score",
                  "distance_m", "address_agrees", "address_check"]
PUBLIC_TENANT_KEYS = ("name", "address", "start", "end", "status", "category", "type", "place",
                      "storefront", "place_status")
TILES = {"file": "buildings.pmtiles", "layer": "buildings", "minzoom": 11, "maxzoom": 16}
PLACES_FILE = "places.json"
# Files of earlier layouts and of the tiles built from an earlier buildings.geojsonl, and the
# places file of an earlier run (written again below when this run has places).
STALE_FILES = ("buildings.geojson", "timelines.json", TILES["file"], PLACES_FILE)


def tenant_sort_key(tenant):
    """start ascending with null last, then name ignoring case, then uniqueid."""
    return (tenant["start"] is None, tenant["start"] or 0, tenant["name"].lower(),
            tenant["uniqueid"])


def year_codes(tenants, last_year, prefix="y"):
    """{'y2014': code, ...}: 1 for an arrival that year, 2 for a departure, 3 for both.

    Administratively closed rows are left out of both: their dates are not real events.
    `prefix` names the properties: "y" for all tenants, "s" when given the storefront tenants only.
    """
    counted = [t for t in tenants if t["status"] != CLOSED_UNKNOWN]
    arrivals = {t["start"] for t in counted if t["start"] is not None}
    departures = {t["end"] for t in counted if t["end"] is not None}
    return {
        f"{prefix}{year}": (year in arrivals) + 2 * (year in departures)
        for year in range(FIRST_YEAR, last_year + 1)
    }


def round_coordinates(value):
    """Round every coordinate in a GeoJSON coordinates array to 6 decimals."""
    if isinstance(value, list):
        return [round_coordinates(item) for item in value]
    return round(value, 6)


def to_json(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def write_text(path, text):
    with open(path, "w", encoding="utf-8", newline="\n") as handle:
        handle.write(text)


def one_entry_per_line(entries, opening, closing):
    """A JSON array or object text with one entry per line; `entries` are JSON texts."""
    return opening + "\n" + ",\n".join(entries) + "\n" + closing + "\n"


def load_tenants(con):
    """All tenants grouped by building id, each list already in timeline order."""
    cur = con.execute(
        "SELECT building_gers_id, uniqueid, name, address, start_year, end_year, status, "
        "category, type, place_gers_id, storefront, place_status, neighborhood FROM tenants"
    )
    by_building = defaultdict(list)
    for (building, uniqueid, name, address, start, end, status, category, type_, place,
         storefront, place_status, neighborhood) in cur.fetchall():
        by_building[building].append({
            "uniqueid": uniqueid, "name": name, "address": address, "start": start, "end": end,
            "status": status, "category": category, "type": type_, "place": place,
            "storefront": storefront, "place_status": place_status,
            "neighborhood": neighborhood,
        })
    for tenants in by_building.values():
        tenants.sort(key=tenant_sort_key)
    return by_building


def load_geometries(con):
    """GeoJSON geometry (rounded) of every building that has a matched registry row."""
    cur = con.execute(
        "SELECT id, ST_AsGeoJSON(geom) FROM buildings "
        "WHERE id IN (SELECT building_gers_id FROM tenants)"
    )
    geometries = {}
    for building, geojson in cur.fetchall():
        geometry = json.loads(geojson)
        geometry["coordinates"] = round_coordinates(geometry["coordinates"])
        geometries[building] = geometry
    return geometries


def bridge_rows(con, checks):
    """The rows of bridge.csv; `checks` maps uniqueid to its address check, None when not run."""
    cur = con.execute(
        "SELECT rb.uniqueid, rb.building_gers_id, rp.place_gers_id, rb.match_method, "
        "rp.score, rb.dist_m, rp.address_agrees "
        "FROM reg_building rb LEFT JOIN reg_place rp USING (uniqueid)"
    )
    rows = [
        [uniqueid, building, place or "", method,
         "" if score is None else f"{score:.4f}", f"{dist_m:.1f}",
         "" if agrees is None else ("yes" if agrees else "no"),
         "" if checks is None else checks[uniqueid]]
        for uniqueid, building, place, method, score, dist_m, agrees in cur.fetchall()
    ]
    rows.sort(key=lambda r: r[0])
    return rows


def building_records(by_building, geometries):
    """One record per building, sorted by id: its tenants, geometry, bounding box and the name of
    its neighborhood (the one most of its tenants hold). ValueError naming a building none of
    whose tenants has a neighborhood name."""
    records = []
    for building in sorted(by_building):
        tenants = by_building[building]
        try:
            name = building_neighborhood([t["neighborhood"] for t in tenants])
        except ValueError:
            raise ValueError(
                f"building {building}: none of its {len(tenants)} tenants has a neighborhood name"
            ) from None
        geometry = geometries[building]
        records.append({"id": building, "tenants": tenants, "geometry": geometry,
                        "bbox": geometry_bbox(geometry), "neighborhood": name})
    return records


def build(db_path, out_dir, as_of, overture_release, addresses=None, *, area, places=None):
    """Write the bundle files into `out_dir` for `area`. Returns the meta dict.

    `addresses` is the Overture addresses parquet file for the address check. When it is None or
    the file does not exist, the address_check column of bridge.csv is empty.

    `places` is the Overture places parquet file of the area, the source of places.json. When it
    is None the bundle has no places.json and no `places` entry in meta.json; a path that does
    not exist is a FileNotFoundError (nothing is written).
    """
    out_dir = Path(out_dir)
    last_year = as_of.year

    con = duckdb.connect(str(db_path), read_only=True)
    try:
        con.execute("LOAD spatial")
        by_building = load_tenants(con)
        geometries = load_geometries(con)
        checks = None
        if addresses is not None and Path(addresses).exists():
            load_address_points(con, addresses)
            checks = dict(address_check_rows(con))
        bridge = bridge_rows(con, checks)
    finally:
        con.close()

    if not by_building:
        raise ValueError("no registry row matched a building: there is no bundle to write")
    records = building_records(by_building, geometries)
    place_table = None if places is None else place_rows(places)
    slugs = slug_table(record["neighborhood"] for record in records)

    features, summary_records, search_buildings = [], [], []
    timelines = defaultdict(list)                        # slug -> one JSON entry per building
    for record in records:
        building, tenants = record["id"], record["tenants"]
        slug = slugs[record["neighborhood"]]
        cx, cy = bbox_center(record["bbox"])
        storefronts = [t for t in tenants if t["storefront"]]
        properties = {"id": building, "n": len(tenants), **year_codes(tenants, last_year),
                      "ns": len(storefronts), **year_codes(storefronts, last_year, prefix="s")}
        features.append(to_json(tile_feature(properties, record["geometry"], slug, cx, cy)))
        public = [{key: t[key] for key in PUBLIC_TENANT_KEYS} for t in tenants]
        timelines[slug].append(f"{to_json(building)}:{to_json(public)}")
        summary_records.append({"slug": slug, "name": record["neighborhood"],
                                "bbox": record["bbox"], "tenants": tenants})
        search_buildings.append({"id": building, "nb": slug, "cx": cx, "cy": cy,
                                 "addresses": [t["address"] for t in tenants]})
    summaries = neighborhood_summaries(summary_records, FIRST_YEAR, last_year)

    meta = {
        "area": area.name,
        "registry_as_of": as_of.isoformat(),
        "overture_release": overture_release,
        "first_year": FIRST_YEAR,
        "last_year": last_year,
        "building_count": len(records),
        "tenant_count": sum(len(record["tenants"]) for record in records),
        "bbox": merge_bboxes(record["bbox"] for record in records),
        "tiles": dict(TILES),
        "neighborhood_count": len(summaries),
    }
    if place_table is not None:
        meta["places"] = {"file": PLACES_FILE, "count": len(place_table),
                          "min_confidence": MIN_CONFIDENCE, "groups": list(GROUP_LABELS)}

    out_dir.mkdir(parents=True, exist_ok=True)
    for name in STALE_FILES:
        (out_dir / name).unlink(missing_ok=True)
    timelines_dir = out_dir / "timelines"
    if timelines_dir.exists():
        shutil.rmtree(timelines_dir)
    timelines_dir.mkdir()
    for slug, entries in timelines.items():
        write_text(timelines_dir / f"{slug}.json", one_entry_per_line(entries, "{", "}"))
    write_text(out_dir / "meta.json", json.dumps(meta, indent=2) + "\n")
    write_text(out_dir / "neighborhoods.json",
               one_entry_per_line((to_json(summary) for summary in summaries), "[", "]"))
    write_text(out_dir / "search.json",
               one_entry_per_line((to_json(row) for row in search_rows(search_buildings)),
                                  "[", "]"))
    if place_table is not None:
        write_text(out_dir / PLACES_FILE,
                   one_entry_per_line((to_json(row) for row in place_table), "[", "]"))
    write_text(out_dir / "buildings.geojsonl", "".join(f"{feature}\n" for feature in features))
    with open(out_dir / "bridge.csv", "w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(BRIDGE_COLUMNS)
        writer.writerows(bridge)
    return meta


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--db", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--as-of", type=date.fromisoformat, required=True,
                        help="registry download date, YYYY-MM-DD")
    parser.add_argument("--overture-release", required=True)
    parser.add_argument("--area", choices=list(AREAS), default=DEFAULT_AREA)
    parser.add_argument("--addresses", type=Path,
                        help="Overture addresses parquet file for the address check of bridge.csv")
    parser.add_argument("--places", type=Path,
                        help="Overture places parquet file of the area, for places.json; "
                             "without it the bundle has no places layer")
    args = parser.parse_args(argv)
    if args.addresses is not None and not args.addresses.exists():
        print(f"{args.addresses} not found: address_check is left empty in bridge.csv",
              file=sys.stderr)
    try:
        build(args.db, args.out, args.as_of, args.overture_release, args.addresses,
              area=get_area(args.area), places=args.places)
    except (ValueError, FileNotFoundError) as error:
        print(f"bundle.py: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
