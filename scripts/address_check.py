"""Check each registry row's building match against the Overture address points.

For a registry row matched to building B, the Overture address points with the same house number
and street (scripts/addresses.py, on both sides) say where that address really is:

    confirmed         a point with that address lies inside B's footprint
    adjacent          none inside, but the nearest is within 30 m of B's footprint
    far               the nearest is more than 30 m from B's footprint
    no_address_point  no point has that house number and street, or the registry address has no
                      usable number and street (it cannot be verified)

Distances are in meters, computed like dist_m in sql/02_join.sql (UTM zone 10N). The check reads
the tables tenants and buildings that scripts/join.py leaves in the database, and an
address_points table (number, street, geom) that load_address_points makes from the Overture
addresses file. Prints the counts per match_method and check:

    python scripts/address_check.py --db build/work.duckdb \\
        --addresses data/mission_addresses.parquet [--far-examples 10]
"""
import argparse
import sys
from collections import Counter
from pathlib import Path

import duckdb

from addresses import normalize_address

CONFIRMED, ADJACENT, FAR, NO_ADDRESS_POINT = "confirmed", "adjacent", "far", "no_address_point"
CHECKS = [CONFIRMED, ADJACENT, FAR, NO_ADDRESS_POINT]
ADJACENT_MAX_M = 30
KEY_FUNCTION = "normalized_address"

# Per registry row, the distance to the nearest address point with the same normalized address:
# in degrees (zero when a point is inside the footprint, as in 02_join.sql) and in meters. Both
# are null when there is no such point.
NEAREST_SQL = """
WITH registry AS (
  SELECT t.uniqueid, normalized_address(t.address) AS key, b.geom AS footprint,
         ST_Transform(b.geom, 'EPSG:4326', 'EPSG:32610', true) AS footprint_m
  FROM tenants t JOIN buildings b ON b.id = t.building_gers_id
),
points AS (
  SELECT normalized_address(number || ' ' || street) AS key, geom,
         ST_Transform(geom, 'EPSG:4326', 'EPSG:32610', true) AS geom_m
  FROM address_points
),
pairs AS (
  SELECT r.uniqueid, ST_Distance(r.footprint, p.geom) AS dist,
         CASE WHEN ST_Distance(r.footprint, p.geom) = 0 THEN 0.0
              ELSE ST_Distance(r.footprint_m, p.geom_m) END AS dist_m
  FROM registry r JOIN points p ON p.key = r.key
),
nearest AS (
  SELECT uniqueid, min(dist) AS dist, min(dist_m) AS dist_m FROM pairs GROUP BY uniqueid
)
SELECT r.uniqueid, n.dist, n.dist_m FROM registry r LEFT JOIN nearest n USING (uniqueid)
"""


def address_key(text):
    """"house number street" of an address after normalization, or None when it has none."""
    normalized = normalize_address(text) if text else None
    return None if normalized is None else " ".join(normalized)


def load_address_points(con, parquet):
    """Make the address_points table (number, street, geom) from the Overture addresses file.

    The table is temporary, so it also works on a read-only database.
    """
    con.execute(
        "CREATE OR REPLACE TEMP TABLE address_points AS "
        "SELECT number, street, geometry AS geom FROM read_parquet(?)", [str(parquet)]
    )


def classify(dist, dist_m):
    """(check, nearest meters) from the distance to the nearest matching point, None if none."""
    if dist is None:
        return NO_ADDRESS_POINT, None
    if dist == 0:
        return CONFIRMED, 0.0
    return (ADJACENT if dist_m <= ADJACENT_MAX_M else FAR), dist_m


def address_check_details(con):
    """[(uniqueid, check, nearest_m)] for every matched registry row, ordered by uniqueid.

    `nearest_m` is the distance in meters from B's footprint to the nearest address point with
    the row's house number and street (0.0 for confirmed), None for no_address_point.
    """
    try:
        con.remove_function(KEY_FUNCTION)
    except duckdb.InvalidInputException:
        pass                                    # not registered yet
    # "special" null handling: a missing address reaches the function and gives a null key
    con.create_function(KEY_FUNCTION, address_key, ["VARCHAR"], "VARCHAR", null_handling="special")
    details = [(uniqueid, *classify(dist, dist_m))
               for uniqueid, dist, dist_m in con.execute(NEAREST_SQL).fetchall()]
    details.sort(key=lambda detail: detail[0])
    return details


def address_check_rows(con):
    """[(uniqueid, check)] for every matched registry row, ordered by uniqueid."""
    return [(uniqueid, check) for uniqueid, check, _ in address_check_details(con)]


def method_counts(con, rows):
    """{(match_method, check): number of registry rows} for the (uniqueid, check) pairs `rows`."""
    methods = dict(con.execute("SELECT uniqueid, match_method FROM reg_building").fetchall())
    return Counter((methods[uniqueid], check) for uniqueid, check in rows)


def format_counts(counts):
    """A table of the counts per match_method (rows) and check (columns), with totals and shares."""
    counts = Counter(counts)
    methods = sorted({method for method, _ in counts})
    header = ["match_method", *CHECKS, "total"]
    body = [[method, *(counts[(method, check)] for check in CHECKS)] for method in methods]
    body.append(["all", *(sum(counts[(method, check)] for method in methods) for check in CHECKS)])
    for row in body:
        row.append(sum(row[1:]))
    grand_total = body[-1][-1]
    share = ["share", *(f"{100 * value / grand_total:.1f}%" if grand_total else "0.0%"
                        for value in body[-1][1:])]
    cells = [header] + [[str(value) for value in row] for row in body] + [share]
    widths = [max(len(row[column]) for row in cells) for column in range(len(header))]
    return "\n".join(
        row[0].ljust(widths[0]) + "".join("  " + value.rjust(width)
                                          for value, width in zip(row[1:], widths[1:]))
        for row in cells
    )


def pick_examples(details, count):
    """`count` far rows spread evenly over the far rows in uniqueid order (all, if fewer)."""
    far = [detail for detail in details if detail[1] == FAR]
    if len(far) <= count:
        return far
    return [far[index * len(far) // count] for index in range(count)]


def format_examples(con, examples):
    """One line per example far row: uniqueid, building id, meters to nearest point, address."""
    tenants = {uniqueid: (building, address) for uniqueid, building, address in con.execute(
        "SELECT uniqueid, building_gers_id, address FROM tenants").fetchall()}
    return "\n".join(
        f"{uniqueid}  {tenants[uniqueid][0]}  {nearest_m:.0f} m  {tenants[uniqueid][1]}"
        for uniqueid, _, nearest_m in examples
    )


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--db", type=Path, required=True, help="work.duckdb left by join.py")
    parser.add_argument("--addresses", type=Path, required=True,
                        help="Overture addresses parquet file")
    parser.add_argument("--far-examples", type=int, default=0, metavar="N",
                        help="also list N far rows, spread evenly over the far rows")
    args = parser.parse_args(argv)
    con = duckdb.connect(str(args.db), read_only=True)
    try:
        con.execute("LOAD spatial")
        load_address_points(con, args.addresses)
        details = address_check_details(con)
        rows = [(uniqueid, check) for uniqueid, check, _ in details]
        print(format_counts(method_counts(con, rows)))
        if args.far_examples:
            print()
            print(f"far rows, {args.far_examples} spread evenly over the "
                  f"{sum(check == FAR for _, check, _ in details)} (uniqueid, building id, "
                  f"meters to the nearest address point, registry address):")
            print(format_examples(con, pick_examples(details, args.far_examples)))
    finally:
        con.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
