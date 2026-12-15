"""The join step: registry cleanup, building match, place match and the tenants table."""
from datetime import date

import duckdb
import pytest

from helpers import (
    cell, center, place_row, registry_row, run_join, square_wkt, AS_OF,
)

A = cell(0, 0)
AT_A = center(0, 0)


def tenants_by_id(db_path):
    con = duckdb.connect(str(db_path), read_only=True)
    cur = con.execute("SELECT * FROM tenants")
    names = [d[0] for d in cur.description]
    rows = {r[0]: dict(zip(names, r)) for r in cur.fetchall()}
    con.close()
    return rows


def table(db_path, name):
    con = duckdb.connect(str(db_path), read_only=True)
    cur = con.execute(f"SELECT * FROM {name} ORDER BY uniqueid")
    names = [d[0] for d in cur.description]
    rows = [dict(zip(names, r)) for r in cur.fetchall()]
    con.close()
    return rows


def join_one(tmp_path, registry, buildings=None, places=(), as_of=AS_OF):
    buildings = buildings or {"b1": square_wkt(*A)}
    return run_join(tmp_path, registry, buildings, places, as_of)


# ---- building match -------------------------------------------------------------------------

def test_point_inside_footprint_is_matched_as_building_inside(tmp_path):
    db = join_one(tmp_path, [registry_row("r1", AT_A)])
    [row] = table(db, "reg_building")
    assert row["building_gers_id"] == "b1"
    assert row["match_method"] == "building_inside"
    assert row["dist"] == 0
    assert row["dist_m"] == 0


def test_point_within_15m_is_matched_to_the_nearest_footprint(tmp_path):
    just_east = (A[0] + 0.0002 + 0.0001, AT_A[1])  # 0.0001 degrees (about 8.8 m) east of the edge
    db = join_one(tmp_path, [registry_row("r1", just_east)])
    [row] = table(db, "reg_building")
    assert row["match_method"] == "building_nearest_15m"
    assert row["dist_m"] == pytest.approx(8.8, abs=0.5)


def test_point_further_than_the_threshold_is_not_matched(tmp_path):
    far_east = (A[0] + 0.0002 + 0.0002, AT_A[1])  # 0.0002 degrees from the edge, over the limit
    db = join_one(tmp_path, [registry_row("r1", far_east)])
    assert table(db, "reg_building") == []
    assert tenants_by_id(db) == {}


def test_nearest_building_wins_over_a_lower_id(tmp_path):
    # Two footprints both within 15 m of the point; the farther one has the smaller id.
    near, far = "z_near", "a_far"
    buildings = {
        near: square_wkt(A[0], A[1]),                      # east edge at A[0] + 0.0002
        far: square_wkt(A[0] + 0.0002 + 0.0002, A[1]),     # west edge 0.0002 further east
    }
    point = (A[0] + 0.0002 + 0.00008, AT_A[1])             # 0.00008 from near, 0.00012 from far
    db = join_one(tmp_path, [registry_row("r1", point)], buildings)
    [row] = table(db, "reg_building")
    assert row["building_gers_id"] == near


def test_equally_near_buildings_are_tied_by_building_id(tmp_path):
    # Dyadic coordinates keep both distances exactly equal in floating point.
    unit, size = 2.0 ** -13, 2.0 ** -12
    x, y = -122.40625, 37.75
    buildings = {
        "b_east": square_wkt(x + unit, y, size),
        "b_west": square_wkt(x - unit - size, y, size),
    }
    db = join_one(tmp_path, [registry_row("r1", (x, y + size / 2))], buildings)
    [row] = table(db, "reg_building")
    assert row["building_gers_id"] == "b_east"  # "b_east" < "b_west"


def test_registry_rows_outside_the_mission_box_or_without_location_or_hood_are_dropped(tmp_path):
    outside = (-122.4290, 37.7600)  # west of the Mission box, with a building around it
    buildings = {"b1": square_wkt(*A), "b2": square_wkt(outside[0] - 0.0001, outside[1] - 0.0001)}
    registry = [
        registry_row("in", AT_A),
        registry_row("outside", outside),
        registry_row("no_location", AT_A, location=None),
        registry_row("no_hood", AT_A, hood=None),
    ]
    db = join_one(tmp_path, registry, buildings)
    assert set(tenants_by_id(db)) == {"in"}


# ---- place match ----------------------------------------------------------------------------

def test_open_row_is_linked_to_a_nearby_place_with_the_same_name(tmp_path):
    place_at = (AT_A[0] + 0.0001, AT_A[1])
    places = [place_row("p1", place_at, "Foreign Cinema", category="restaurant")]
    db = join_one(tmp_path, [registry_row("r1", AT_A, dba="FOREIGN CINEMA")], places=places)
    [link] = table(db, "reg_place")
    assert link["place_gers_id"] == "p1"
    assert link["score"] == pytest.approx(1.0)
    tenant = tenants_by_id(db)["r1"]
    assert tenant["place_gers_id"] == "p1"
    assert tenant["category"] == "restaurant"


def test_place_with_a_different_name_is_not_linked(tmp_path):
    places = [place_row("p1", AT_A, "Completely Unrelated Laundromat")]
    db = join_one(tmp_path, [registry_row("r1", AT_A, dba="Foreign Cinema")], places=places)
    assert table(db, "reg_place") == []
    tenant = tenants_by_id(db)["r1"]
    assert tenant["place_gers_id"] is None and tenant["category"] is None


@pytest.mark.parametrize("offset, linked", [(0.0007, True), (0.0009, False)])
def test_place_is_linked_only_within_0_0008_degrees(tmp_path, offset, linked):
    places = [place_row("p1", (AT_A[0] + offset, AT_A[1]), "Foreign Cinema")]
    db = join_one(tmp_path, [registry_row("r1", AT_A, dba="Foreign Cinema")], places=places)
    assert [r["place_gers_id"] for r in table(db, "reg_place")] == (["p1"] if linked else [])


def test_closed_and_administratively_closed_rows_are_not_linked_to_places(tmp_path):
    places = [place_row("p1", AT_A, "Foreign Cinema")]
    registry = [
        registry_row("closed", AT_A, dba="Foreign Cinema", start="2010-01-01", end="2019-01-01"),
        registry_row("admin", AT_A, dba="Foreign Cinema", admin_closed=True),
        registry_row("open", AT_A, dba="Foreign Cinema"),
    ]
    db = join_one(tmp_path, registry, places=places)
    assert [r["uniqueid"] for r in table(db, "reg_place")] == ["open"]


def test_best_scoring_place_wins_and_equal_scores_are_tied_by_place_id(tmp_path):
    places = [
        place_row("p_close", AT_A, "Foreign Cinema Restaurant"),
        place_row("p_exact_b", AT_A, "Foreign Cinema"),
        place_row("p_exact_a", AT_A, "Foreign Cinema"),
    ]
    db = join_one(tmp_path, [registry_row("r1", AT_A, dba="Foreign Cinema")], places=places)
    [link] = table(db, "reg_place")
    assert link["place_gers_id"] == "p_exact_a"


def test_linked_place_without_a_category_gives_null_category(tmp_path):
    places = [place_row("p1", AT_A, "Foreign Cinema", category=None)]
    db = join_one(tmp_path, [registry_row("r1", AT_A, dba="Foreign Cinema")], places=places)
    tenant = tenants_by_id(db)["r1"]
    assert tenant["place_gers_id"] == "p1"
    assert tenant["category"] is None


# ---- tenant fields --------------------------------------------------------------------------

@pytest.mark.parametrize("dba, owner, expected", [
    ("Real Name", "Owner Inc", "Real Name"),
    ("N/A", "Owner Inc", "Owner Inc"),
    ("n/a", "Owner Inc", "Owner Inc"),
    ("", "Owner Inc", "Owner Inc"),
    ("   ", "Owner Inc", "Owner Inc"),
    (None, "Owner Inc", "Owner Inc"),
    ("N/A", "N/A", "(unnamed)"),
    ("", "", "(unnamed)"),
    (None, None, "(unnamed)"),
    ("Real Name", "N/A", "Real Name"),
])
def test_name_fallback_chain(tmp_path, dba, owner, expected):
    db = join_one(tmp_path, [registry_row("r1", AT_A, dba=dba, owner=owner)])
    assert tenants_by_id(db)["r1"]["name"] == expected


@pytest.mark.parametrize("address, expected", [
    ("2534 Mission St", "2534 Mission St"),
    ("N/A", ""),
    ("n/a", ""),
    ("", ""),
    (None, ""),
])
def test_address_is_empty_when_missing_or_not_applicable(tmp_path, address, expected):
    db = join_one(tmp_path, [registry_row("r1", AT_A, address=address)])
    assert tenants_by_id(db)["r1"]["address"] == expected


def test_start_dates_outside_1900_to_the_as_of_date_become_null(tmp_path):
    registry = [
        registry_row("old", AT_A, start="1899-12-31"),
        registry_row("first", AT_A, start="1900-01-01"),
        registry_row("as_of_day", AT_A, start="2026-12-14"),
        registry_row("future", AT_A, start="2026-12-15"),
        registry_row("missing", AT_A, start=None),
    ]
    tenants = tenants_by_id(join_one(tmp_path, registry))
    assert {uid: t["start_year"] for uid, t in tenants.items()} == {
        "old": None, "first": 1900, "as_of_day": 2026, "future": None, "missing": None,
    }


def test_status_and_end_year(tmp_path):
    registry = [
        registry_row("open", AT_A, start="2015-01-01"),
        registry_row("closed", AT_A, start="2015-01-01", end="2019-06-30"),
        registry_row("closed_on_as_of", AT_A, start="2015-01-01", end="2026-12-14"),
        registry_row("end_after_as_of", AT_A, start="2015-01-01", end="2026-12-15"),
        registry_row("admin", AT_A, start="2015-01-01", end="2018-12-31", admin_closed=True),
    ]
    tenants = tenants_by_id(join_one(tmp_path, registry))
    assert {uid: (t["status"], t["end_year"]) for uid, t in tenants.items()} == {
        "open": ("open", None),
        "closed": ("closed", 2019),
        "closed_on_as_of": ("closed", 2026),
        "end_after_as_of": ("open", None),
        "admin": ("closed_unknown", None),
    }


def test_the_as_of_date_is_a_parameter_not_the_current_date(tmp_path):
    registry = [registry_row("r1", AT_A, start="2023-05-01", end="2024-08-01")]
    early = tenants_by_id(join_one(tmp_path / "early", registry, as_of=date(2024, 1, 1)))["r1"]
    late = tenants_by_id(join_one(tmp_path / "late", registry, as_of=date(2025, 1, 1)))["r1"]
    assert (early["start_year"], early["status"], early["end_year"]) == (2023, "open", None)
    assert (late["start_year"], late["status"], late["end_year"]) == (2023, "closed", 2024)
