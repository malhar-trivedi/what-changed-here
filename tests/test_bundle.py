"""The bundle step: year codes, timelines, buildings.geojson, meta.json and bridge.csv."""
import re
import subprocess
import sys
from datetime import date
from pathlib import Path

import pytest

from helpers import (
    AS_OF, OVERTURE_RELEASE, cell, center, codes, place_row, props_by_id, read_bundle,
    registry_row, run_pipeline, square_wkt, write_dataset,
)

REPO = Path(__file__).resolve().parent.parent
BUNDLE_FILES = ["meta.json", "buildings.geojson", "timelines.json", "bridge.csv"]
TENANT_KEYS = ["name", "address", "start", "end", "status", "category", "type", "place"]

AT_A = center(0, 0)
AT_B = center(1, 0)
BUILDINGS = {"b1": square_wkt(*cell(0, 0)), "b2": square_wkt(*cell(1, 0))}


def make_bundle(tmp_path, registry, buildings=None, places=(), as_of=AS_OF):
    buildings = buildings or {"b1": BUILDINGS["b1"]}
    return read_bundle(run_pipeline(tmp_path, registry, buildings, places, as_of))


def row(uniqueid, **kwargs):
    return registry_row(uniqueid, AT_A, **kwargs)


def only_year(code, year, last=2026):
    """Expected codes: `code` in `year`, 0 in every other year."""
    return {y: (code if y == year else 0) for y in range(2014, last + 1)}


# ---- year codes -----------------------------------------------------------------------------

def test_arrival_gives_code_1_in_the_start_year(tmp_path):
    parsed = make_bundle(tmp_path, [row("r1", start="2018-05-01")])
    assert codes(props_by_id(parsed)["b1"]) == only_year(1, 2018)


def test_departure_gives_code_2_in_the_end_year(tmp_path):
    parsed = make_bundle(tmp_path, [row("r1", start="2010-01-01", end="2019-03-01")])
    assert codes(props_by_id(parsed)["b1"]) == only_year(2, 2019)


def test_arrival_and_departure_of_different_tenants_in_one_year_gives_code_3(tmp_path):
    registry = [
        row("leaves", start="2010-01-01", end="2020-03-01"),
        row("arrives", start="2020-09-01"),
    ]
    parsed = make_bundle(tmp_path, registry)
    expected = only_year(3, 2020)
    assert codes(props_by_id(parsed)["b1"]) == expected


def test_one_tenant_arriving_and_leaving_in_the_same_year_gives_code_3(tmp_path):
    parsed = make_bundle(tmp_path, [row("r1", start="2017-02-01", end="2017-11-01")])
    assert codes(props_by_id(parsed)["b1"]) == only_year(3, 2017)


def test_years_without_arrivals_or_departures_have_code_0(tmp_path):
    registry = [row("first", start="2016-01-01"), row("second", start="2020-01-01")]
    props = props_by_id(make_bundle(tmp_path, registry))["b1"]
    assert props["y2018"] == 0
    assert codes(props)[2016] == 1 and codes(props)[2020] == 1
    assert sum(1 for code in codes(props).values() if code) == 2


def test_open_row_that_started_before_2014_gives_code_0_in_every_year(tmp_path):
    parsed = make_bundle(tmp_path, [row("r1", start="2003-04-01")])
    assert codes(props_by_id(parsed)["b1"]) == {y: 0 for y in range(2014, 2027)}


def test_administratively_closed_row_is_closed_unknown_and_changes_no_code(tmp_path):
    registry = [
        row("admin", start="2018-01-01", end="2019-12-31", admin_closed=True),
        row("normal", start="2020-02-01"),
    ]
    parsed = make_bundle(tmp_path, registry)
    assert codes(props_by_id(parsed)["b1"]) == only_year(1, 2020)
    admin = next(t for t in parsed["timelines"]["b1"] if t["status"] == "closed_unknown")
    assert admin["end"] is None
    assert admin["start"] == 2018


def test_building_with_only_administratively_closed_rows_is_all_zero_but_listed(tmp_path):
    parsed = make_bundle(tmp_path, [row("admin", start="2018-01-01", admin_closed=True)])
    props = props_by_id(parsed)["b1"]
    assert props["n"] == 1
    assert codes(props) == {y: 0 for y in range(2014, 2027)}


# ---- timelines ------------------------------------------------------------------------------

def test_tenant_has_exactly_the_contract_keys_and_values(tmp_path):
    registry = [
        row("open", dba="Foreign Cinema", address="2534 Mission St", start="1998-06-01"),
        row("closed", dba="Laszlo", address="2534 Mission St", start="2005-01-01", end="2013-05-01"),
    ]
    places = [place_row("p1", AT_A, "Foreign Cinema", category="restaurant")]
    timeline = make_bundle(tmp_path, registry, places=places)["timelines"]["b1"]
    assert all(list(t) == TENANT_KEYS for t in timeline)
    by_name = {t["name"]: t for t in timeline}
    assert by_name["Foreign Cinema"] == {
        "name": "Foreign Cinema", "address": "2534 Mission St", "start": 1998, "end": None,
        "status": "open", "category": "restaurant", "type": "Restaurant", "place": "p1",
    }
    assert by_name["Laszlo"] == {
        "name": "Laszlo", "address": "2534 Mission St", "start": 2005, "end": 2013,
        "status": "closed", "category": None, "type": None, "place": None,
    }


def test_type_reaches_the_timeline_from_category_license_and_naics(tmp_path):
    registry = [
        row("cat", dba="Foreign Cinema", lic="RESTAURANT - UNDER 1,000 SQFT", naics="722511"),
        row("lic", dba="Laszlo", lic="RESTAURANT - UNDER 1,000 SQFT", naics="722511"),
        row("naics", dba="Tartine", lic="Multiple", naics="445"),
        row("none", dba="Nothing Here", lic="", naics="04"),
    ]
    places = [place_row("p1", AT_A, "Foreign Cinema", category="personal_or_beauty_service")]
    timeline = make_bundle(tmp_path, registry, places=places)["timelines"]["b1"]
    assert {t["name"]: (t["category"], t["type"]) for t in timeline} == {
        "Foreign Cinema": ("personal_or_beauty_service", "Personal or beauty service"),
        "Laszlo": (None, "Restaurant - under 1,000 sqft"),
        "Tartine": (None, "Retail trade"),
        "Nothing Here": (None, None),
    }


def test_the_other_bundle_files_do_not_depend_on_the_type(tmp_path):
    """Only timelines.json carries `type`: meta, geojson and bridge ignore license and NAICS."""
    plain = [row("r1", dba="Laszlo"), registry_row("r2", AT_B, dba="Tartine")]
    typed = [row("r1", dba="Laszlo", lic="MASSAGE ESTABLISHMENT", naics="812199"),
             registry_row("r2", AT_B, dba="Tartine", lic="CATERER", naics="722511")]
    without = read_files(run_pipeline(tmp_path / "plain", plain, BUILDINGS))
    with_type = read_files(run_pipeline(tmp_path / "typed", typed, BUILDINGS))
    for name in ("meta.json", "buildings.geojson", "bridge.csv"):
        assert without[name] == with_type[name]
    assert without["timelines.json"] != with_type["timelines.json"]


def test_name_address_and_start_fallbacks_reach_the_timeline(tmp_path):
    registry = [
        row("owner", dba="N/A", owner="Owner Inc", address="N/A", start="2027-01-01"),
        row("anon", dba="", owner="", address=None, start="1850-01-01"),
    ]
    timeline = make_bundle(tmp_path, registry)["timelines"]["b1"]
    assert sorted((t["name"], t["address"], t["start"]) for t in timeline) == [
        ("(unnamed)", "", None), ("Owner Inc", "", None),
    ]


def test_tenants_are_sorted_by_start_then_name_ignoring_case_then_uniqueid(tmp_path):
    registry = [
        row("u5", dba="Aardvark", start=None),
        row("u3", dba="beta", start="2014-03-01"),
        row("u9", dba="Alpha", start="2014-08-01"),
        row("u1", dba="alpha", start="2014-02-01"),
        row("u4", dba="Zed", start="2016-01-01"),
    ]
    timeline = make_bundle(tmp_path, registry)["timelines"]["b1"]
    # u1 and u9 tie on start and on name ignoring case, so the uniqueid decides: u1 first.
    assert [t["name"] for t in timeline] == ["alpha", "Alpha", "beta", "Zed", "Aardvark"]
    assert [t["start"] for t in timeline] == [2014, 2014, 2014, 2016, None]


def test_n_equals_the_timeline_length(tmp_path):
    registry = [
        row("a1", start="2015-01-01"),
        row("a2", start=None),
        row("a3", admin_closed=True),
        registry_row("b1", AT_B, start="2019-01-01"),
    ]
    parsed = make_bundle(tmp_path, registry, BUILDINGS)
    props = props_by_id(parsed)
    assert props["b1"]["n"] == 3 and len(parsed["timelines"]["b1"]) == 3
    assert props["b2"]["n"] == 1 and len(parsed["timelines"]["b2"]) == 1


def test_buildings_without_a_matched_row_are_left_out(tmp_path):
    parsed = make_bundle(tmp_path, [row("r1")], BUILDINGS)
    assert [f["properties"]["id"] for f in parsed["geojson"]["features"]] == ["b1"]
    assert list(parsed["timelines"]) == ["b1"]


# ---- buildings.geojson ----------------------------------------------------------------------

def test_features_are_sorted_by_id_and_timeline_keys_equal_the_feature_ids(tmp_path):
    buildings = {"b_c": BUILDINGS["b1"], "b_a": BUILDINGS["b2"],
                 "b_b": square_wkt(*cell(2, 0))}
    registry = [registry_row("r1", center(0, 0)), registry_row("r2", center(1, 0)),
                registry_row("r3", center(2, 0))]
    parsed = make_bundle(tmp_path, registry, buildings)
    ids = [f["properties"]["id"] for f in parsed["geojson"]["features"]]
    assert ids == ["b_a", "b_b", "b_c"]
    assert list(parsed["timelines"]) == ids


def test_coordinates_are_rounded_to_6_decimals(tmp_path):
    wkt = ("POLYGON((-122.4199876543 37.7600012345,-122.4197876543 37.7600012345,"
           "-122.4197876543 37.7602012345,-122.4199876543 37.7602012345,"
           "-122.4199876543 37.7600012345))")
    parsed = make_bundle(tmp_path, [row("r1")], {"b1": wkt})
    [feature] = parsed["geojson"]["features"]
    assert feature["type"] == "Feature"
    assert feature["geometry"] == {"type": "Polygon", "coordinates": [[
        [-122.419988, 37.760001], [-122.419788, 37.760001], [-122.419788, 37.760201],
        [-122.419988, 37.760201], [-122.419988, 37.760001],
    ]]}


def test_geojson_is_a_feature_collection_with_the_property_order_of_the_contract(tmp_path):
    parsed = make_bundle(tmp_path, [row("r1")])
    assert parsed["geojson"]["type"] == "FeatureCollection"
    [feature] = parsed["geojson"]["features"]
    assert list(feature["properties"]) == ["id", "n"] + [f"y{y}" for y in range(2014, 2027)]


# ---- meta.json ------------------------------------------------------------------------------

def test_meta_json_fields_and_counts(tmp_path):
    registry = [row("a1"), row("a2"), registry_row("b1", AT_B)]
    parsed = make_bundle(tmp_path, registry, BUILDINGS)
    assert parsed["meta"] == {
        "area": "mission",
        "registry_as_of": "2026-12-14",
        "overture_release": OVERTURE_RELEASE,
        "first_year": 2014,
        "last_year": 2026,
        "building_count": 2,
        "tenant_count": 3,
    }
    assert list(parsed["meta"]) == [
        "area", "registry_as_of", "overture_release", "first_year", "last_year",
        "building_count", "tenant_count",
    ]
    assert parsed["meta"]["building_count"] == len(parsed["geojson"]["features"])
    assert parsed["meta"]["tenant_count"] == sum(len(v) for v in parsed["timelines"].values())


def test_last_year_follows_the_as_of_year(tmp_path):
    as_of = date(2024, 6, 30)
    registry = [
        row("r1", dba="recent", start="2024-03-01"),
        row("r2", dba="later_start", start="2025-02-01"),                # after as-of: unknown
        row("r3", dba="later_end", start="2020-01-01", end="2024-08-01"),  # still open at as-of
    ]
    parsed = make_bundle(tmp_path, registry, as_of=as_of)
    assert parsed["meta"]["last_year"] == 2024
    assert parsed["meta"]["registry_as_of"] == "2024-06-30"
    props = props_by_id(parsed)["b1"]
    assert list(props) == ["id", "n"] + [f"y{y}" for y in range(2014, 2025)]
    assert codes(props, last=2024) == {**{y: 0 for y in range(2014, 2025)}, 2020: 1, 2024: 1}
    tenants = {t["name"]: (t["start"], t["end"], t["status"]) for t in parsed["timelines"]["b1"]}
    assert tenants == {
        "recent": (2024, None, "open"),
        "later_start": (None, None, "open"),
        "later_end": (2020, None, "open"),
    }


# ---- bridge.csv -----------------------------------------------------------------------------

def test_bridge_csv_rows_header_and_formatting(tmp_path):
    just_east = (cell(1, 0)[0] + 0.0002 + 0.0001, center(1, 0)[1])  # about 8.8 m from building b2
    registry = [
        row("z_inside", dba="Foreign Cinema"),
        registry_row("a_near", just_east, dba="Nobody"),
    ]
    places = [place_row("p1", AT_A, "Foreign Cinema")]
    out_dir = run_pipeline(tmp_path, registry, BUILDINGS, places)
    header = (out_dir / "bridge.csv").read_text(encoding="utf-8").splitlines()[0]
    assert header == "uniqueid,building_gers_id,place_gers_id,match_method,score,distance_m"
    rows = read_bundle(out_dir)["bridge"]
    assert [r["uniqueid"] for r in rows] == ["a_near", "z_inside"]
    near, inside = rows
    assert (near["building_gers_id"], near["match_method"]) == ("b2", "building_nearest_15m")
    assert near["place_gers_id"] == "" and near["score"] == ""
    assert re.fullmatch(r"\d+\.\d", near["distance_m"])
    assert float(near["distance_m"]) == pytest.approx(8.8, abs=0.5)
    assert inside == {
        "uniqueid": "z_inside", "building_gers_id": "b1", "place_gers_id": "p1",
        "match_method": "building_inside", "score": "1.0000", "distance_m": "0.0",
    }


def test_bridge_has_one_row_per_tenant(tmp_path):
    registry = [row("r1"), row("r2"), registry_row("r3", AT_B)]
    parsed = make_bundle(tmp_path, registry, BUILDINGS)
    assert len(parsed["bridge"]) == parsed["meta"]["tenant_count"] == 3


# ---- determinism ----------------------------------------------------------------------------

def sample_dataset():
    registry = [
        row("r1", dba="Foreign Cinema", start="1998-06-01", lic="RESTAURANT - OVER 2,000 SQFT"),
        row("r2", dba="Laszlo", start="2014-01-01", end="2020-01-01", lic="Multiple", naics="722511"),
        row("r3", dba="N/A", owner="Owner", admin_closed=True),
        registry_row("r4", AT_B, start="2021-04-01", lic="CATERER"),
    ]
    places = [place_row("p1", AT_A, "Foreign Cinema", category="restaurant")]
    return registry, BUILDINGS, places


def read_files(out_dir):
    return {name: (Path(out_dir) / name).read_bytes() for name in BUNDLE_FILES}


def test_output_is_identical_when_run_twice(tmp_path):
    registry, buildings, places = sample_dataset()
    first = read_files(run_pipeline(tmp_path / "one", registry, buildings, places))
    second = read_files(run_pipeline(tmp_path / "two", registry, buildings, places))
    assert first == second


def test_command_line_scripts_write_the_four_files_identically_on_every_run(tmp_path):
    registry, buildings, places = sample_dataset()
    data_dir = tmp_path / "data"
    write_dataset(data_dir, registry, buildings, places)
    outputs = []
    for name in ("one", "two"):
        db, out = tmp_path / name / "work.duckdb", tmp_path / name / "bundle"
        subprocess.run(
            [sys.executable, str(REPO / "scripts" / "join.py"), "--data-dir", str(data_dir),
             "--db", str(db), "--as-of", "2026-12-14"],
            check=True, capture_output=True, text=True)
        subprocess.run(
            [sys.executable, str(REPO / "scripts" / "bundle.py"), "--db", str(db), "--out", str(out),
             "--as-of", "2026-12-14", "--overture-release", OVERTURE_RELEASE],
            check=True, capture_output=True, text=True)
        outputs.append(read_files(out))
    assert outputs[0] == outputs[1]
    assert set(outputs[0]) == set(BUNDLE_FILES)
