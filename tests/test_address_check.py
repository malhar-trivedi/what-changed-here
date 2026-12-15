"""The address check on building matches (scripts/address_check.py).

The unit tests run on small DuckDB tables with the columns the check reads: tenants (uniqueid,
building_gers_id, address), buildings (id, geom) and address_points (number, street, geom).
Building b1 is the square of grid cell (0, 0), about 17 m wide; the other buildings and the
address points are placed relative to its east edge, in meters.
"""
import math
import re

import duckdb
import pytest

import address_check
from helpers import SIZE, cell, registry_row, run_join, square_wkt

# One degree of longitude at the latitude of the test squares (the meters a UTM projection gives
# are within 0.1 percent of this).
METERS_PER_LON_DEGREE = 111_320 * math.cos(math.radians(37.76))

B1_WEST, B1_SOUTH = cell(0, 0)
B1_EAST = B1_WEST + SIZE
MID_LAT = B1_SOUTH + SIZE / 2


def meters_east_of_b1(meters):
    """A (lon, lat) point `meters` east of building b1's east edge (negative: inside b1)."""
    return (B1_EAST + meters / METERS_PER_LON_DEGREE, MID_LAT)


def building_east_of_b1(meters):
    """WKT of a building the size of b1 whose west edge is `meters` east of b1's east edge."""
    return square_wkt(B1_EAST + meters / METERS_PER_LON_DEGREE, B1_SOUTH)


INSIDE_B1 = meters_east_of_b1(-8)
BUILDINGS = {"b1": square_wkt(B1_WEST, B1_SOUTH), "b2": building_east_of_b1(10)}


def make_con(tenants, points, buildings=None):
    """An in-memory database with the tables the check reads.

    `tenants` is [(uniqueid, building id, address)], `points` is [(number, street, (lon, lat))].
    """
    buildings = buildings or BUILDINGS
    con = duckdb.connect()
    con.execute("LOAD spatial")
    con.execute("CREATE TABLE buildings (id VARCHAR, geom GEOMETRY)")
    for building_id, wkt in buildings.items():
        con.execute("INSERT INTO buildings VALUES (?, ST_GeomFromText(?))", [building_id, wkt])
    con.execute(
        "CREATE TABLE tenants (uniqueid VARCHAR, building_gers_id VARCHAR, address VARCHAR)")
    con.executemany("INSERT INTO tenants VALUES (?, ?, ?)", tenants)
    con.execute("CREATE TABLE address_points (number VARCHAR, street VARCHAR, geom GEOMETRY)")
    for number, street, (lon, lat) in points:
        con.execute("INSERT INTO address_points VALUES (?, ?, ST_GeomFromText(?))",
                    [number, street, f"POINT ({lon} {lat})"])
    return con


def check_one(address, points, building="b1"):
    """The check of a single registry row at `address`, matched to `building`."""
    con = make_con([("r1", building, address)], points)
    [(uniqueid, check)] = address_check.address_check_rows(con)
    assert uniqueid == "r1"
    return check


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


# ---- the four checks ------------------------------------------------------------------------

def test_a_point_inside_the_building_confirms_the_match():
    assert check_one("100 Valencia St", [("100", "VALENCIA ST", INSIDE_B1)]) == "confirmed"


def test_a_point_in_the_neighbouring_building_10_m_away_is_adjacent():
    # b2 starts 10 m east of b1; the point sits 2 m inside b2, so 12 m from b1
    point = meters_east_of_b1(12)
    assert check_one("100 Valencia St", [("100", "VALENCIA ST", point)]) == "adjacent"


def test_a_point_200_m_away_is_far():
    point = meters_east_of_b1(200)
    assert check_one("100 Valencia St", [("100", "VALENCIA ST", point)]) == "far"


def test_30_m_is_the_threshold_between_adjacent_and_far():
    assert check_one("100 Valencia St",
                     [("100", "VALENCIA ST", meters_east_of_b1(28))]) == "adjacent"
    assert check_one("100 Valencia St",
                     [("100", "VALENCIA ST", meters_east_of_b1(32))]) == "far"


def test_no_point_with_that_number_and_street_is_no_address_point():
    points = [("102", "VALENCIA ST", INSIDE_B1),         # other number, same street
              ("100", "GUERRERO ST", INSIDE_B1)]         # same number, other street
    assert check_one("100 Valencia St", points) == "no_address_point"


def test_no_points_at_all_is_no_address_point():
    assert check_one("100 Valencia St", []) == "no_address_point"


@pytest.mark.parametrize("address", ["", "Valencia St", "N/A", "San Francisco CA 94110", "100"])
def test_an_address_without_a_usable_number_and_street_is_no_address_point(address):
    # even with a point sitting right there
    assert check_one(address, [("100", "VALENCIA ST", INSIDE_B1)]) == "no_address_point"


# ---- what does not matter -------------------------------------------------------------------

@pytest.mark.parametrize("address", [
    "100 Valencia St", "100 Valencia Street", "100 VALENCIA ST #4 San Francisco CA 94110",
    "100 Valencia St Ste 200", "100 valencia st apt 3", "100 Valencia St, San Francisco, CA",
    "100A Valencia St",
])
def test_unit_suffixes_case_and_street_vs_st_do_not_matter(address):
    assert check_one(address, [("100", "VALENCIA ST", INSIDE_B1)]) == "confirmed"


@pytest.mark.parametrize("street", ["VALENCIA ST", "Valencia Street", "valencia st"])
def test_the_point_s_street_spelling_does_not_matter(street):
    assert check_one("100 Valencia St", [("100", street, INSIDE_B1)]) == "confirmed"


def test_a_directional_word_is_abbreviated_on_both_sides():
    point = [("850", "SOUTH VAN NESS AVENUE", INSIDE_B1)]
    assert check_one("850 S Van Ness Ave", point) == "confirmed"


def test_points_without_a_number_or_street_are_ignored():
    points = [(None, "VALENCIA ST", INSIDE_B1), ("100", None, INSIDE_B1),
              ("", "VALENCIA ST", INSIDE_B1)]
    assert check_one("100 Valencia St", points) == "no_address_point"


# ---- several points -------------------------------------------------------------------------

def test_the_point_inside_the_building_wins_over_a_nearer_one_outside():
    # the confirming point is at the far west end of b1; the other is 1 m outside its east edge,
    # right next to where the registry row would sit
    inside_west = (B1_WEST + SIZE / 10, MID_LAT)
    points = [("100", "VALENCIA ST", meters_east_of_b1(1)),
              ("100", "VALENCIA ST", inside_west)]
    assert check_one("100 Valencia St", points) == "confirmed"
    assert check_one("100 Valencia St", points[::-1]) == "confirmed"


def test_with_no_point_inside_the_nearest_one_decides():
    points = [("100", "VALENCIA ST", meters_east_of_b1(200)),
              ("100", "VALENCIA ST", meters_east_of_b1(12))]
    assert check_one("100 Valencia St", points) == "adjacent"


def test_points_of_other_addresses_do_not_count():
    points = [("102", "VALENCIA ST", INSIDE_B1), ("100", "VALENCIA ST", meters_east_of_b1(200))]
    assert check_one("100 Valencia St", points) == "far"


def test_every_row_is_checked_against_its_own_building():
    # one point, inside b2; the same address registered in b1 and in b2
    point = [("100", "VALENCIA ST", meters_east_of_b1(12))]
    con = make_con([("in_b1", "b1", "100 Valencia St"), ("in_b2", "b2", "100 Valencia St")], point)
    assert address_check.address_check_rows(con) == [("in_b1", "adjacent"), ("in_b2", "confirmed")]


# ---- output ---------------------------------------------------------------------------------

def test_one_row_per_registry_row_ordered_by_uniqueid():
    tenants = [("r3", "b1", "100 Valencia St"), ("a1", "b1", "N/A"), ("r10", "b1", "1 Nowhere St"),
               ("B2", "b2", "100 Valencia St")]
    con = make_con(tenants, [("100", "VALENCIA ST", INSIDE_B1)])
    rows = address_check.address_check_rows(con)
    assert rows == [("B2", "adjacent"), ("a1", "no_address_point"), ("r10", "no_address_point"),
                    ("r3", "confirmed")]
    assert all(isinstance(uniqueid, str) and isinstance(check, str) for uniqueid, check in rows)


def test_the_check_can_run_twice_on_one_connection():
    con = make_con([("r1", "b1", "100 Valencia St")], [("100", "VALENCIA ST", INSIDE_B1)])
    assert address_check.address_check_rows(con) == address_check.address_check_rows(con)


def test_details_add_the_distance_to_the_nearest_matching_point():
    tenants = [("r_confirmed", "b1", "100 Valencia St"), ("r_adjacent", "b1", "102 Valencia St"),
               ("r_far", "b1", "104 Valencia St"), ("r_none", "b1", "106 Valencia St")]
    points = [("100", "VALENCIA ST", INSIDE_B1), ("102", "VALENCIA ST", meters_east_of_b1(12)),
              ("104", "VALENCIA ST", meters_east_of_b1(200)),
              ("104", "VALENCIA ST", meters_east_of_b1(300))]
    con = make_con(tenants, points)
    details = {uniqueid: (check, nearest)
               for uniqueid, check, nearest in address_check.address_check_details(con)}
    assert details["r_confirmed"] == ("confirmed", 0.0)
    assert details["r_adjacent"][0] == "adjacent"
    assert details["r_adjacent"][1] == pytest.approx(12, abs=0.5)
    assert details["r_far"][0] == "far"
    assert details["r_far"][1] == pytest.approx(200, abs=1)       # the nearer of the two points
    assert details["r_none"] == ("no_address_point", None)


# ---- the Overture addresses file ------------------------------------------------------------

def test_load_address_points_reads_number_street_and_geometry_from_the_parquet(tmp_path):
    parquet = tmp_path / "addresses.parquet"
    write_addresses(parquet, [("100", "VALENCIA ST", INSIDE_B1, "211"),
                              ("102", "VALENCIA ST", meters_east_of_b1(200))])
    con = make_con([("r1", "b1", "100 Valencia St"), ("r2", "b1", "102 Valencia St")], [])
    address_check.load_address_points(con, parquet)
    assert con.execute("SELECT number, street FROM address_points ORDER BY number").fetchall() == [
        ("100", "VALENCIA ST"), ("102", "VALENCIA ST")]
    assert address_check.address_check_rows(con) == [("r1", "confirmed"), ("r2", "far")]


def test_the_check_works_on_a_read_only_database(tmp_path):
    parquet = tmp_path / "addresses.parquet"
    write_addresses(parquet, [("100", "VALENCIA ST", INSIDE_B1)])
    db = tmp_path / "work.duckdb"
    writer = make_con([("r1", "b1", "100 Valencia St")], [])
    writer.execute(f"ATTACH '{db}' AS saved")
    writer.execute("CREATE TABLE saved.buildings AS SELECT * FROM buildings")
    writer.execute("CREATE TABLE saved.tenants AS SELECT * FROM tenants")
    writer.close()
    con = duckdb.connect(str(db), read_only=True)
    con.execute("LOAD spatial")
    address_check.load_address_points(con, parquet)
    assert address_check.address_check_rows(con) == [("r1", "confirmed")]


# ---- the command line -----------------------------------------------------------------------

def test_format_counts_prints_the_counts_per_match_method_and_check():
    counts = {("building_inside", "confirmed"): 6, ("building_inside", "far"): 1,
              ("building_nearest_15m", "adjacent"): 2, ("building_nearest_15m", "far"): 1}
    lines = address_check.format_counts(counts).splitlines()
    table = [line.split() for line in lines]
    assert table[0] == ["match_method", "confirmed", "adjacent", "far", "no_address_point", "total"]
    assert table[1] == ["building_inside", "6", "0", "1", "0", "7"]
    assert table[2] == ["building_nearest_15m", "0", "2", "1", "0", "3"]
    assert table[3] == ["all", "6", "2", "2", "0", "10"]
    assert table[4] == ["share", "60.0%", "20.0%", "20.0%", "0.0%", "100.0%"]


def synthetic_snapshot(tmp_path):
    """A joined work.duckdb and an addresses file: one row per check, one outside the 15 m match."""
    registry = [
        registry_row("r_confirmed", INSIDE_B1, address="100 Valencia St"),
        registry_row("r_adjacent", INSIDE_B1, address="102 Valencia St"),
        registry_row("r_far", INSIDE_B1, address="104 Valencia St"),
        registry_row("r_none", INSIDE_B1, address="106 Valencia St"),
        # 5 m east of b1: matched to it by the 15 m rule
        registry_row("r_nearest", meters_east_of_b1(5), address="108 Valencia St"),
    ]
    db = run_join(tmp_path, registry, {"b1": BUILDINGS["b1"]})
    parquet = tmp_path / "addresses.parquet"
    write_addresses(parquet, [
        ("100", "VALENCIA ST", INSIDE_B1), ("102", "VALENCIA ST", meters_east_of_b1(12)),
        ("104", "VALENCIA ST", meters_east_of_b1(200)),
        ("108", "VALENCIA ST", meters_east_of_b1(12)),
    ])
    return db, parquet


def test_main_prints_the_counts_per_match_method_and_check(tmp_path, capsys):
    db, parquet = synthetic_snapshot(tmp_path)
    assert address_check.main(["--db", str(db), "--addresses", str(parquet)]) == 0
    table = [line.split() for line in capsys.readouterr().out.splitlines()]
    assert table[0] == ["match_method", "confirmed", "adjacent", "far", "no_address_point", "total"]
    assert ["building_inside", "1", "1", "1", "1", "4"] in table
    assert ["building_nearest_15m", "0", "1", "0", "0", "1"] in table
    assert ["all", "1", "2", "1", "1", "5"] in table


def test_main_lists_far_examples_when_asked(tmp_path, capsys):
    db, parquet = synthetic_snapshot(tmp_path)
    assert address_check.main(["--db", str(db), "--addresses", str(parquet),
                               "--far-examples", "3"]) == 0
    out = capsys.readouterr().out
    assert "r_far" in out and "104 Valencia St" in out and "b1" in out
    assert re.search(r"\b200 m\b", out)                   # meters to the nearest address point
    assert "r_confirmed" not in out


def test_far_examples_are_spread_evenly_over_the_far_rows():
    details = [(f"r{i:02d}", "far", 40.0 + i) for i in range(20)]
    details += [("a_other", "confirmed", 0.0)]
    picked = address_check.pick_examples(details, 5)
    assert [uniqueid for uniqueid, *_ in picked] == ["r00", "r04", "r08", "r12", "r16"]
    assert address_check.pick_examples(details[:3], 10) == details[:3]
