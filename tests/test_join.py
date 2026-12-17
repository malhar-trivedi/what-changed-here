"""The join step: registry cleanup, building match, place match and the tenants table."""
from datetime import date

import duckdb
import pytest

import join
from areas import Area, get_area
from helpers import (
    cell, center, place_row, registry_row, run_join, square_wkt, write_dataset, AS_OF, MISSION,
)

SAN_FRANCISCO = get_area("san-francisco")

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


# ---- area -----------------------------------------------------------------------------------

WEST_OF_THE_MISSION = (-122.4290, 37.7600)  # outside the Mission box, inside the city box


def area_dataset():
    """A building with a row in the Mission box, and one with a row just west of it."""
    buildings = {
        "b_in": square_wkt(*A),
        "b_west": square_wkt(WEST_OF_THE_MISSION[0] - 0.0001, WEST_OF_THE_MISSION[1] - 0.0001),
    }
    registry = [registry_row("in", AT_A), registry_row("west", WEST_OF_THE_MISSION)]
    return registry, buildings


def table_names(db_path):
    con = duckdb.connect(str(db_path), read_only=True)
    names = {row[0] for row in con.execute("SHOW TABLES").fetchall()}
    con.close()
    return names


def test_the_scope_table_holds_the_registry_rows_inside_the_area_box(tmp_path):
    registry, buildings = area_dataset()
    registry.append(registry_row("no_hood", AT_A, hood=None))
    db = run_join(tmp_path, registry, buildings, area=MISSION)
    assert [row["uniqueid"] for row in table(db, "scope")] == ["in"]
    names = table_names(db)
    assert {"registry", "scope", "buildings", "places", "reg_building", "reg_place",
            "tenants"} <= names
    assert "mission" not in names


def test_a_wider_area_keeps_a_registry_row_the_mission_box_drops(tmp_path):
    registry, buildings = area_dataset()
    mission = run_join(tmp_path / "mission", registry, buildings, area=MISSION)
    city = run_join(tmp_path / "city", registry, buildings, area=SAN_FRANCISCO)
    assert set(tenants_by_id(mission)) == {"in"}
    assert set(tenants_by_id(city)) == {"in", "west"}
    assert [row["uniqueid"] for row in table(city, "scope")] == ["in", "west"]


def test_the_box_comes_from_the_area_and_not_from_the_mission(tmp_path):
    registry, buildings = area_dataset()
    around_west = Area("test-box", "box", (-122.4300, 37.7590, -122.4280, 37.7610))
    db = run_join(tmp_path, registry, buildings, area=around_west)
    assert set(tenants_by_id(db)) == {"west"}


def test_the_input_files_are_named_after_the_prefix_of_the_area(tmp_path):
    registry, buildings = area_dataset()
    write_dataset(tmp_path / "data", registry, buildings, area=MISSION)   # mission_*.parquet only
    join.run(tmp_path / "data", tmp_path / "ok.duckdb", AS_OF, MISSION)
    with pytest.raises(duckdb.IOException, match="sf_buildings"):
        join.run(tmp_path / "data", tmp_path / "missing.duckdb", AS_OF, SAN_FRANCISCO)


def test_command_line_area_option_picks_the_files_and_the_box(tmp_path):
    registry, buildings = area_dataset()
    write_dataset(tmp_path / "city", registry, buildings, area=SAN_FRANCISCO)
    write_dataset(tmp_path / "mission", registry, buildings)
    common = ["--as-of", "2026-12-14"]
    assert join.main(["--data-dir", str(tmp_path / "city"), "--db", str(tmp_path / "city.duckdb"),
                      *common, "--area", "san-francisco"]) == 0
    assert join.main(["--data-dir", str(tmp_path / "mission"),
                      "--db", str(tmp_path / "mission.duckdb"), *common]) == 0     # the default
    assert set(tenants_by_id(tmp_path / "city.duckdb")) == {"in", "west"}
    assert set(tenants_by_id(tmp_path / "mission.duckdb")) == {"in"}


def test_command_line_rejects_an_unknown_area(tmp_path, capsys):
    with pytest.raises(SystemExit) as exit_info:
        join.main(["--data-dir", str(tmp_path), "--db", str(tmp_path / "w.duckdb"),
                   "--as-of", "2026-12-14", "--area", "nope"])
    assert exit_info.value.code != 0
    err = capsys.readouterr().err
    assert "mission" in err and "san-francisco" in err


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


# ---- type (docs/bundle-contract.md, "Type") ---------------------------------------------------

# The NAICS sector table of the contract, copied here so the SQL is checked against the document
# and not against itself.
NAICS_SECTORS = {
    "11": "Agriculture, forestry and fishing", "21": "Mining and oil and gas", "22": "Utilities",
    "23": "Construction", "31": "Manufacturing", "32": "Manufacturing", "33": "Manufacturing",
    "42": "Wholesale trade", "44": "Retail trade", "45": "Retail trade",
    "48": "Transportation and warehousing", "49": "Transportation and warehousing",
    "51": "Information", "52": "Finance and insurance", "53": "Real estate and rental",
    "54": "Professional, scientific and technical services", "55": "Management of companies",
    "56": "Administrative and support services", "61": "Educational services",
    "62": "Health care and social assistance", "71": "Arts, entertainment and recreation",
    "72": "Accommodation and food services", "81": "Other services", "92": "Public administration",
}

# Three registry rows are linked to an Overture place (their dba matches the place name, and the
# three names are far apart so no row links to another row's place); every other row is unlinked.
LINKED = {
    "Foreign Cinema": ("restaurant", "cat_wins_over_license_and_naics"),
    "Laszlo": ("personal_or_beauty_service", "cat_humanized"),
    "Tartine Bakery": (None, "place_without_category_falls_to_license"),
}

# (uniqueid, dba, place category, lic_code_description, naics, expected type)
TYPE_CASES = [
    # 1. Overture category: humanized, wins over the license and NAICS
    ("cat_wins_over_license_and_naics", "Foreign Cinema", "restaurant",
     "RESTAURANT - UNDER 1,000 SQFT", "722511", "Restaurant"),
    ("cat_humanized", "Laszlo", "personal_or_beauty_service", "MASSAGE ESTABLISHMENT", "812199",
     "Personal or beauty service"),
    # 2. license description, sentence-cased
    ("place_without_category_falls_to_license", "Tartine Bakery", None,
     "TATTOO, BODY PIERCING, PRACTITIONER", "722511", "Tattoo, body piercing, practitioner"),
    ("lic_upper", "Row 01", None, "RESTAURANT - UNDER 1,000 SQFT", "541511",
     "Restaurant - under 1,000 sqft"),
    ("lic_mixed_case", "Row 02", None, "Bar & Tavern", None, "Bar & tavern"),
    ("lic_padded", "Row 03", None, "  MASSAGE ESTABLISHMENT  ", None, "Massage establishment"),
    # license Multiple (any case) or blank is skipped: NAICS next, then null
    ("lic_multiple", "Row 04", None, "Multiple", "722511", "Accommodation and food services"),
    ("lic_multiple_upper", "Row 05", None, "MULTIPLE", "722511", "Accommodation and food services"),
    ("lic_multiple_lower", "Row 06", None, "multiple", "541511",
     "Professional, scientific and technical services"),
    ("lic_multiple_padded", "Row 07", None, " Multiple ", "4445", "Retail trade"),
    ("lic_multiple_no_naics", "Row 08", None, "Multiple", None, None),
    ("lic_blank", "Row 09", None, "", "722511", "Accommodation and food services"),
    ("lic_spaces", "Row 10", None, "   ", "722511", "Accommodation and food services"),
    ("lic_null", "Row 11", None, None, "722511", "Accommodation and food services"),
    ("lic_blank_no_naics", "Row 12", None, "", None, None),
    # 3. NAICS sector: 6 digits, 2 digits, 3 and 4 digits, 44 and 45
    ("naics_6_digits", "Row 13", None, None, "722511", "Accommodation and food services"),
    ("naics_2_digits", "Row 14", None, None, "54", "Professional, scientific and technical services"),
    ("naics_3_digits", "Row 15", None, None, "445", "Retail trade"),
    ("naics_4_digits", "Row 16", None, None, "5400", "Professional, scientific and technical services"),
    ("naics_44", "Row 17", None, None, "441110", "Retail trade"),
    ("naics_45", "Row 18", None, None, "453998", "Retail trade"),
    ("naics_padded", "Row 19", None, None, " 54 ", "Professional, scientific and technical services"),
    # invalid NAICS gives null
    ("naics_n_a", "Row 20", None, None, "n/a", None),
    ("naics_04", "Row 21", None, None, "04", None),
    ("naics_00", "Row 22", None, None, "00", None),
    ("naics_letters", "Row 23", None, None, "abc", None),
    ("naics_one_digit", "Row 24", None, None, "7", None),
    ("naics_not_a_sector", "Row 25", None, None, "12", None),
    ("naics_not_a_sector_6", "Row 26", None, None, "999999", None),
    ("naics_four_digits_not_a_sector", "Row 27", None, None, "1521", None),
    ("naics_letter_inside", "Row 28", None, None, "72a511", None),
    ("naics_decimal", "Row 29", None, None, "54.0", None),
    ("naics_inner_space", "Row 30", None, None, "5 4", None),
    ("naics_blank", "Row 31", None, None, "", None),
    # nothing available
    ("nothing", "Row 32", None, None, None, None),
]
# one row per sector code, to check the whole table (and that 31, 32, 33 and 48, 49 share a name)
TYPE_CASES += [
    (f"sector_{code}", f"Row {40 + i}", None, None, f"{code}1234", name)
    for i, (code, name) in enumerate(NAICS_SECTORS.items())
]


@pytest.fixture(scope="module")
def typed(tmp_path_factory):
    """The tenants table of one dataset holding every TYPE_CASES row, keyed by uniqueid."""
    registry = [registry_row(uid, AT_A, dba=dba, lic=lic, naics=naics)
                for uid, dba, _, lic, naics, _ in TYPE_CASES]
    places = [place_row(f"p_{uid}", AT_A, dba, category=category)
              for uid, dba, category, _, _, _ in TYPE_CASES if dba in LINKED]
    db = run_join(tmp_path_factory.mktemp("typed"), registry, {"b1": square_wkt(*A)}, places)
    return tenants_by_id(db)


def test_the_type_cases_cover_the_linked_rows_as_intended():
    assert {uid for uid, dba, *_ in TYPE_CASES if dba in LINKED} == {v[1] for v in LINKED.values()}


@pytest.mark.parametrize("uniqueid, expected",
                         [(uid, expected) for uid, *_, expected in TYPE_CASES],
                         ids=[case[0] for case in TYPE_CASES])
def test_type_follows_the_category_license_naics_chain(typed, uniqueid, expected):
    assert typed[uniqueid]["type"] == expected


def test_the_linked_rows_really_are_linked_to_their_places(typed):
    assert {uid: typed[uid]["category"] for uid in
            ("cat_wins_over_license_and_naics", "cat_humanized",
             "place_without_category_falls_to_license", "lic_upper")} == {
        "cat_wins_over_license_and_naics": "restaurant",
        "cat_humanized": "personal_or_beauty_service",
        "place_without_category_falls_to_license": None,
        "lic_upper": None,
    }


def test_category_stays_the_raw_overture_value(typed):
    assert typed["cat_humanized"]["category"] == "personal_or_beauty_service"
    assert typed["cat_humanized"]["type"] == "Personal or beauty service"


def test_every_naics_sector_of_the_contract_is_covered(typed):
    assert {typed[f"sector_{code}"]["type"] for code in NAICS_SECTORS} == set(NAICS_SECTORS.values())
