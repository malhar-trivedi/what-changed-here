"""Write the data bundle (docs/bundle-contract.md) from the tables left by scripts/join.py.

    python scripts/bundle.py --db build/work.duckdb --out build/bundle \\
        --as-of 2026-12-14 --overture-release 2026-11-18.0 \\
        --addresses data/mission_addresses.parquet [--area mission|san-francisco]

`--area` (default mission) is the area scripts/join.py was run for; it names the area in meta.json.

Writes meta.json, buildings.geojson, timelines.json and bridge.csv. The output depends only on the
database, the addresses file and the arguments, so repeated runs give identical bytes. Without
the addresses file bridge.csv is still written, with an empty address_check column
(scripts/address_check.py).
"""
import argparse
import csv
import json
import sys
from collections import defaultdict
from datetime import date
from pathlib import Path

import duckdb

from address_check import address_check_rows, load_address_points
from areas import AREAS, DEFAULT_AREA, get_area

FIRST_YEAR = 2014
CLOSED_UNKNOWN = "closed_unknown"
BRIDGE_COLUMNS = ["uniqueid", "building_gers_id", "place_gers_id", "match_method", "score",
                  "distance_m", "address_agrees", "address_check"]
PUBLIC_TENANT_KEYS = ("name", "address", "start", "end", "status", "category", "type", "place",
                      "storefront", "place_status")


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


def load_tenants(con):
    """All tenants grouped by building id, each list already in timeline order."""
    cur = con.execute(
        "SELECT building_gers_id, uniqueid, name, address, start_year, end_year, status, "
        "category, type, place_gers_id, storefront, place_status FROM tenants"
    )
    by_building = defaultdict(list)
    for (building, uniqueid, name, address, start, end, status, category, type_, place,
         storefront, place_status) in cur.fetchall():
        by_building[building].append({
            "uniqueid": uniqueid, "name": name, "address": address, "start": start, "end": end,
            "status": status, "category": category, "type": type_, "place": place,
            "storefront": storefront, "place_status": place_status,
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


def build(db_path, out_dir, as_of, overture_release, addresses=None, *, area):
    """Write the four bundle files into `out_dir` for `area`. Returns the meta dict.

    `addresses` is the Overture addresses parquet file for the address check. When it is None or
    the file does not exist, the address_check column of bridge.csv is empty.
    """
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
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

    features, timelines = [], []
    for building in sorted(by_building):
        tenants = by_building[building]
        storefronts = [t for t in tenants if t["storefront"]]
        properties = {"id": building, "n": len(tenants), **year_codes(tenants, last_year),
                      "ns": len(storefronts), **year_codes(storefronts, last_year, prefix="s")}
        features.append(to_json(
            {"type": "Feature", "properties": properties, "geometry": geometries[building]}))
        public = [{key: t[key] for key in PUBLIC_TENANT_KEYS} for t in tenants]
        timelines.append(f"{to_json(building)}:{to_json(public)}")

    meta = {
        "area": area.name,
        "registry_as_of": as_of.isoformat(),
        "overture_release": overture_release,
        "first_year": FIRST_YEAR,
        "last_year": last_year,
        "building_count": len(by_building),
        "tenant_count": sum(len(tenants) for tenants in by_building.values()),
    }

    write_text(out_dir / "meta.json", json.dumps(meta, indent=2) + "\n")
    write_text(out_dir / "buildings.geojson",
               '{"type":"FeatureCollection","features":[\n' + ",\n".join(features) + "\n]}\n")
    write_text(out_dir / "timelines.json", "{\n" + ",\n".join(timelines) + "\n}\n")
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
    args = parser.parse_args(argv)
    if args.addresses is not None and not args.addresses.exists():
        print(f"{args.addresses} not found: address_check is left empty in bridge.csv",
              file=sys.stderr)
    build(args.db, args.out, args.as_of, args.overture_release, args.addresses,
          area=get_area(args.area))
    return 0


if __name__ == "__main__":
    sys.exit(main())
