"""The bundle step: year codes, timelines, the whole-city layout (docs/bundle-contract.md),
meta.json and bridge.csv."""
import json
import random
import re
import subprocess
import sys
from datetime import date
from pathlib import Path

import pytest

import bundle
from areas import get_area
from helpers import (
    AS_OF, MISSION, OVERTURE_RELEASE, SIZE, cell, center, codes, place_row, props_by_id,
    read_bundle, registry_row, run_join, run_pipeline, square_wkt, write_addresses, write_dataset,
)

REPO = Path(__file__).resolve().parent.parent
FLAT_FILES = ["meta.json", "neighborhoods.json", "search.json", "places.json",
              "buildings.geojsonl", "bridge.csv"]
OLD_LAYOUT_FILES = ["buildings.geojson", "timelines.json", "buildings.pmtiles"]
TENANT_KEYS = ["name", "address", "start", "end", "status", "category", "type", "place",
               "storefront", "place_status"]
BRIDGE_HEADER = ("uniqueid,building_gers_id,place_gers_id,match_method,score,distance_m,"
                 "address_agrees,address_check")
ADDRESS_CHECKS = {"confirmed", "adjacent", "far", "no_address_point"}
LANDLORD = "531120"        # a NAICS code that makes a row a non-storefront

AT_A = center(0, 0)
AT_B = center(1, 0)
BUILDINGS = {"b1": square_wkt(*cell(0, 0)), "b2": square_wkt(*cell(1, 0))}
# The places.json entry of meta.json. A dataset written without places holds the one placeholder
# place of tests/helpers.py (Far Away Place), which places.json keeps like any open place.
GROUPS = ["Food & Drink", "Shopping", "Arts & Sights", "Parks & Recreation", "Everything else"]
PLACES_META_ONE = {"file": "places.json", "count": 1, "min_confidence": 0.6, "groups": GROUPS}


def make_bundle(tmp_path, registry, buildings=None, places=(), as_of=AS_OF):
    buildings = buildings or {"b1": BUILDINGS["b1"]}
    return read_bundle(run_pipeline(tmp_path, registry, buildings, places, as_of))


def row(uniqueid, **kwargs):
    return registry_row(uniqueid, AT_A, **kwargs)


def only_year(code, year, last=2026):
    """Expected codes: `code` in `year`, 0 in every other year."""
    return {y: (code if y == year else 0) for y in range(2014, last + 1)}


def storefront_codes(props, first=2014, last=2026):
    """The storefront-only year codes (s<year>) of one feature as a {year: code} dict."""
    return {y: props[f"s{y}"] for y in range(first, last + 1)}


def nonzero(code_by_year):
    return {y: code for y, code in code_by_year.items() if code}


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
        "storefront": True, "place_status": "open",
    }
    assert by_name["Laszlo"] == {
        "name": "Laszlo", "address": "2534 Mission St", "start": 2005, "end": 2013,
        "status": "closed", "category": None, "type": None, "place": None,
        "storefront": True, "place_status": None,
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
    """Only the timelines carry `type`: every other file ignores license and NAICS."""
    plain = [row("r1", dba="Laszlo"), registry_row("r2", AT_B, dba="Tartine")]
    typed = [row("r1", dba="Laszlo", lic="MASSAGE ESTABLISHMENT", naics="812199"),
             registry_row("r2", AT_B, dba="Tartine", lic="CATERER", naics="722511")]
    without = read_files(run_pipeline(tmp_path / "plain", plain, BUILDINGS))
    with_type = read_files(run_pipeline(tmp_path / "typed", typed, BUILDINGS))
    assert without.keys() == with_type.keys()
    for name in without:
        if name.startswith("timelines/"):
            assert without[name] != with_type[name], name
        else:
            assert without[name] == with_type[name], name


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
    assert [f["properties"]["id"] for f in parsed["features"]] == ["b1"]
    assert list(parsed["timelines"]) == ["b1"]


# ---- buildings.geojsonl ---------------------------------------------------------------------

def test_features_are_sorted_by_id_and_timeline_keys_equal_the_feature_ids(tmp_path):
    buildings = {"b_c": BUILDINGS["b1"], "b_a": BUILDINGS["b2"],
                 "b_b": square_wkt(*cell(2, 0))}
    registry = [registry_row("r1", center(0, 0)), registry_row("r2", center(1, 0)),
                registry_row("r3", center(2, 0))]
    parsed = make_bundle(tmp_path, registry, buildings)
    ids = [f["properties"]["id"] for f in parsed["features"]]
    assert ids == ["b_a", "b_b", "b_c"]
    assert sorted(parsed["timelines"]) == ids


def test_coordinates_are_rounded_to_6_decimals(tmp_path):
    wkt = ("POLYGON((-122.4199876543 37.7600012345,-122.4197876543 37.7600012345,"
           "-122.4197876543 37.7602012345,-122.4199876543 37.7602012345,"
           "-122.4199876543 37.7600012345))")
    parsed = make_bundle(tmp_path, [row("r1")], {"b1": wkt})
    [feature] = parsed["features"]
    assert feature["type"] == "Feature"
    assert feature["geometry"] == {"type": "Polygon", "coordinates": [[
        [-122.419988, 37.760001], [-122.419788, 37.760001], [-122.419788, 37.760201],
        [-122.419988, 37.760201], [-122.419988, 37.760001],
    ]]}


def test_geojsonl_has_one_feature_per_line_with_the_property_order_of_the_contract(tmp_path):
    out_dir = run_pipeline(tmp_path, [row("r1"), registry_row("r2", AT_B)], BUILDINGS)
    text = (out_dir / "buildings.geojsonl").read_text(encoding="utf-8")
    assert text.endswith("\n") and "\n\n" not in text
    lines = text.splitlines()
    assert len(lines) == 2
    for line in lines:
        feature = json.loads(line)
        assert feature["type"] == "Feature"
        assert list(feature) == ["type", "properties", "geometry"]
        assert list(feature["properties"]) == (
            ["id", "n"] + [f"y{y}" for y in range(2014, 2027)]
            + ["ns"] + [f"s{y}" for y in range(2014, 2027)] + ["nb", "cx", "cy"])


# ---- meta.json ------------------------------------------------------------------------------

def test_meta_area_is_the_name_of_the_area_given(tmp_path):
    san_francisco = get_area("san-francisco")
    parsed = read_bundle(run_pipeline(tmp_path, [row("r1")], BUILDINGS, area=san_francisco))
    assert parsed["meta"]["area"] == "san-francisco"
    other = read_bundle(run_pipeline(tmp_path / "mission", [row("r1")], BUILDINGS, area=MISSION))
    assert other["meta"]["area"] == "mission"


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
        "bbox": [-122.42, 37.76, -122.4188, 37.7602],
        "tiles": {"file": "buildings.pmtiles", "layer": "buildings", "minzoom": 11, "maxzoom": 16},
        "neighborhood_count": 1,
        "places": PLACES_META_ONE,
    }
    assert list(parsed["meta"]) == [
        "area", "registry_as_of", "overture_release", "first_year", "last_year",
        "building_count", "tenant_count", "bbox", "tiles", "neighborhood_count", "places",
    ]
    assert list(parsed["meta"]["tiles"]) == ["file", "layer", "minzoom", "maxzoom"]
    assert parsed["meta"]["building_count"] == len(parsed["features"])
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
    assert list(props) == (["id", "n"] + [f"y{y}" for y in range(2014, 2025)]
                           + ["ns"] + [f"s{y}" for y in range(2014, 2025)] + ["nb", "cx", "cy"])
    assert codes(props, last=2024) == {**{y: 0 for y in range(2014, 2025)}, 2020: 1, 2024: 1}
    tenants = {t["name"]: (t["start"], t["end"], t["status"]) for t in parsed["timelines"]["b1"]}
    assert tenants == {
        "recent": (2024, None, "open"),
        "later_start": (None, None, "open"),
        "later_end": (2020, None, "open"),
    }


# ---- storefront ------------------------------------------------------------------------------

def test_tenants_carry_storefront_and_place_status(tmp_path):
    registry = [
        row("shop", dba="Foreign Cinema", address="2534 Mission St"),
        row("landlord", dba="Holdings LLC", naics=LANDLORD),
        row("unit", dba="Back Office", address="100 Valencia St #4"),
        row("building", dba="2200 Bryant St Bldg"),
        row("on_corridor", dba="Landlord On Mission", naics=LANDLORD, corridor="Mission Street"),
        row("gone", dba="Laszlo", address="2534 Mission St"),
    ]
    places = [place_row("p1", AT_A, "Foreign Cinema", status="permanently_closed"),
              place_row("p2", AT_A, "Laszlo", status=None)]
    timeline = make_bundle(tmp_path, registry, places=places)["timelines"]["b1"]
    assert {t["name"]: (t["storefront"], t["place_status"]) for t in timeline} == {
        "Foreign Cinema": (True, "permanently_closed"),
        "Holdings LLC": (False, None),
        "Back Office": (False, None),
        "2200 Bryant St Bldg": (False, None),
        "Landlord On Mission": (True, None),
        "Laszlo": (True, None),
    }


def test_ns_counts_the_storefront_tenants(tmp_path):
    registry = [
        row("a"), row("b"), row("c", naics=LANDLORD), row("d", naics=LANDLORD),
        row("e", address="1 A St #4"),
        registry_row("f", AT_B), registry_row("g", AT_B, naics=LANDLORD),
    ]
    parsed = make_bundle(tmp_path, registry, BUILDINGS)
    props = props_by_id(parsed)
    for building, tenants in parsed["timelines"].items():
        assert props[building]["ns"] == sum(t["storefront"] for t in tenants)
    assert (props["b1"]["n"], props["b1"]["ns"]) == (5, 2)
    assert (props["b2"]["n"], props["b2"]["ns"]) == (2, 1)


def test_storefront_and_other_arrivals_in_the_same_year_give_code_1_in_both_families(tmp_path):
    registry = [row("shop", dba="Shop", start="2018-05-01"),
                row("landlord", dba="Landlord", start="2018-09-01", naics=LANDLORD)]
    props = props_by_id(make_bundle(tmp_path, registry))["b1"]
    assert props["ns"] == 1
    assert nonzero(codes(props)) == {2018: 1}
    assert nonzero(storefront_codes(props)) == {2018: 1}


def test_a_building_whose_only_tenant_is_a_non_storefront_has_all_storefront_codes_0(tmp_path):
    registry = [row("landlord", dba="Landlord", start="2019-03-01", end="2022-04-01",
                    naics=LANDLORD)]
    props = props_by_id(make_bundle(tmp_path, registry))["b1"]
    assert props["n"] == 1 and props["ns"] == 0
    assert storefront_codes(props) == {y: 0 for y in range(2014, 2027)}
    assert nonzero(codes(props)) == {2019: 1, 2022: 2}      # the y codes are unchanged


def test_storefront_codes_count_only_storefront_tenants(tmp_path):
    registry = [
        row("shop", dba="Shop", start="2016-01-01", end="2019-06-01"),
        row("office", dba="Office", start="2017-01-01", end="2021-06-01", address="1 A St Ste 3"),
        row("landlord", dba="Landlord", start="2019-02-01", naics=LANDLORD),
        row("later_shop", dba="Later Shop", start="2019-08-01"),
    ]
    props = props_by_id(make_bundle(tmp_path, registry))["b1"]
    assert props["ns"] == 2
    assert nonzero(codes(props)) == {2016: 1, 2017: 1, 2019: 3, 2021: 2}
    assert nonzero(storefront_codes(props)) == {2016: 1, 2019: 3}


def test_administratively_closed_storefront_rows_change_no_storefront_code(tmp_path):
    registry = [
        row("admin", dba="Admin", start="2018-01-01", end="2019-12-31", admin_closed=True),
        row("normal", dba="Normal", start="2020-02-01"),
    ]
    props = props_by_id(make_bundle(tmp_path, registry))["b1"]
    assert props["ns"] == 2          # both are storefront tenants, though one adds no code
    assert nonzero(storefront_codes(props)) == {2020: 1}


def test_storefront_codes_are_a_subset_of_the_year_codes_in_every_building_and_year(tmp_path):
    rng = random.Random(7)                      # fixed seed: the same rows on every run
    registry = []
    for number in range(24):
        start = rng.choice([None] + list(range(2012, 2027)))
        end = rng.choice([None] + list(range(2012, 2027)))
        registry.append(registry_row(
            f"r{number:03d}", AT_A if number % 2 else AT_B, dba=f"Row {number}",
            start=None if start is None else f"{start}-03-01",
            end=None if end is None else f"{end}-09-01",
            admin_closed=rng.random() < 0.2, naics=LANDLORD if rng.random() < 0.4 else None))
    parsed = make_bundle(tmp_path, registry, BUILDINGS)
    all_props = props_by_id(parsed)
    assert len(all_props) == 2
    for props in all_props.values():
        assert 0 < props["ns"] < props["n"]
        for year in range(2014, 2027):
            assert props[f"s{year}"] & ~props[f"y{year}"] == 0, (props["id"], year)
    # the check is not vacuous: the two families do differ somewhere
    assert any(props[f"s{year}"] != props[f"y{year}"]
               for props in all_props.values() for year in range(2014, 2027))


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
    assert header == BRIDGE_HEADER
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
        "address_agrees": "no", "address_check": "",       # no addresses file in this run
    }
    assert near["address_agrees"] == ""


def test_bridge_has_one_row_per_tenant(tmp_path):
    registry = [row("r1"), row("r2"), registry_row("r3", AT_B)]
    parsed = make_bundle(tmp_path, registry, BUILDINGS)
    assert len(parsed["bridge"]) == parsed["meta"]["tenant_count"] == 3


def test_address_agrees_is_yes_no_or_empty(tmp_path):
    registry = [
        row("a_yes", dba="Foreign Cinema", address="2534 Mission St #4 San Francisco CA"),
        row("b_no", dba="Laszlo", address="100 Valencia St"),
        row("c_no_address", dba="Cafe Bello", address="100 Valencia St"),
        row("d_unlinked", dba="Nothing Like Them", address="2534 Mission St"),
        row("e_dropped", dba="Tartine Bakery", address="2534 Mission St"),
    ]
    places = [
        place_row("p1", AT_A, "Foreign Cinema", address="2534 Mission Street"),
        place_row("p2", AT_A, "Laszlo", address="999 Elsewhere St"),
        place_row("p3", AT_A, "Cafe Bella", address=None),
        place_row("p4", AT_A, "Tartine", address="999 Elsewhere St"),
    ]
    rows = {r["uniqueid"]: r for r in make_bundle(tmp_path, registry, places=places)["bridge"]}
    assert {uid: (r["place_gers_id"], r["address_agrees"]) for uid, r in rows.items()} == {
        "a_yes": ("p1", "yes"),
        "b_no": ("p2", "no"),                  # score 1.0000: kept without the address
        "c_no_address": ("p3", "no"),          # score 0.96: kept without the address
        "d_unlinked": ("", ""),
        "e_dropped": ("", ""),                 # score 0.90 and addresses disagree: not linked
    }
    assert rows["e_dropped"]["score"] == ""
    assert rows["c_no_address"]["score"] == "0.9600"


# ---- bridge.csv: address_check ----------------------------------------------------------------

B1_EAST_EDGE = cell(0, 0)[0] + SIZE
ADDRESS_POINTS = [
    ("100", "VALENCIA ST", AT_A),                                     # inside b1
    ("102", "Valencia Street", (B1_EAST_EDGE + 0.0002, AT_A[1])),     # about 18 m east of b1
    ("104", "VALENCIA ST", AT_B),                                     # inside b2, about 80 m away
]
ADDRESS_ROWS = [
    row("r1_confirmed", address="100 Valencia St #4 San Francisco CA"),
    row("r2_adjacent", address="102 Valencia St"),
    row("r3_far", address="104 Valencia St"),
    row("r4_no_point", address="106 Valencia St"),
    row("r5_no_number", address="Valencia St"),
    registry_row("r6_in_b2", AT_B, address="104 Valencia St"),
]


def bundle_each_over_one_join(tmp_path, registry, addresses_by_name):
    """Join once, then write one bundle per (directory name -> addresses argument)."""
    db = run_join(tmp_path, registry, BUILDINGS)
    for name, addresses in addresses_by_name.items():
        bundle.build(db, tmp_path / name, AS_OF, OVERTURE_RELEASE, addresses=addresses,
                     area=MISSION)
    return {name: tmp_path / name for name in addresses_by_name}


def test_address_check_is_the_last_bridge_column_with_one_of_the_four_values(tmp_path):
    parquet = tmp_path / "addresses.parquet"
    write_addresses(parquet, ADDRESS_POINTS)
    [out_dir] = bundle_each_over_one_join(tmp_path, ADDRESS_ROWS, {"with": parquet}).values()
    assert (out_dir / "bridge.csv").read_text(encoding="utf-8").splitlines()[0] == BRIDGE_HEADER
    rows = read_bundle(out_dir)["bridge"]
    assert list(rows[0])[-1] == "address_check"
    assert {r["uniqueid"]: r["address_check"] for r in rows} == {
        "r1_confirmed": "confirmed", "r2_adjacent": "adjacent", "r3_far": "far",
        "r4_no_point": "no_address_point", "r5_no_number": "no_address_point",
        "r6_in_b2": "confirmed",
    }
    assert all(r["address_check"] in ADDRESS_CHECKS for r in rows)


def test_address_check_is_empty_when_the_addresses_file_is_missing(tmp_path):
    out_dirs = bundle_each_over_one_join(
        tmp_path, ADDRESS_ROWS, {"missing": tmp_path / "no_such_file.parquet", "none": None})
    for out_dir in out_dirs.values():
        rows = read_bundle(out_dir)["bridge"]
        assert len(rows) == len(ADDRESS_ROWS)
        assert {r["address_check"] for r in rows} == {""}
        assert (out_dir / "bridge.csv").read_text(encoding="utf-8").splitlines()[0] == BRIDGE_HEADER
    assert read_files(out_dirs["missing"]) == read_files(out_dirs["none"])


def without_last_column(csv_bytes):
    return [line.rsplit(b",", 1)[0] for line in csv_bytes.splitlines()]


def test_the_check_changes_only_the_address_check_column_of_the_bundle(tmp_path):
    parquet = tmp_path / "addresses.parquet"
    write_addresses(parquet, ADDRESS_POINTS)
    out_dirs = bundle_each_over_one_join(tmp_path, ADDRESS_ROWS, {"off": None, "on": parquet})
    off, on = read_files(out_dirs["off"]), read_files(out_dirs["on"])
    for name in on:
        if name != "bridge.csv":
            assert on[name] == off[name], name
    assert on["bridge.csv"] != off["bridge.csv"]
    assert without_last_column(on["bridge.csv"]) == without_last_column(off["bridge.csv"])


def test_the_bundle_with_the_address_check_is_identical_when_run_twice(tmp_path):
    parquet = tmp_path / "addresses.parquet"
    write_addresses(parquet, ADDRESS_POINTS)
    out_dirs = bundle_each_over_one_join(tmp_path, ADDRESS_ROWS, {"one": parquet, "two": parquet})
    assert read_files(out_dirs["one"]) == read_files(out_dirs["two"])


def test_bundle_command_takes_the_addresses_file_and_tolerates_a_missing_one(tmp_path):
    data_dir = tmp_path / "data"
    write_dataset(data_dir, ADDRESS_ROWS, BUILDINGS)
    parquet = tmp_path / "addresses.parquet"
    write_addresses(parquet, ADDRESS_POINTS)
    db = tmp_path / "work.duckdb"
    subprocess.run(
        [sys.executable, str(REPO / "scripts" / "join.py"), "--data-dir", str(data_dir),
         "--db", str(db), "--as-of", "2026-12-14"],
        check=True, capture_output=True, text=True)
    checks = {}
    for name, addresses in (("with", parquet), ("without", tmp_path / "no_such_file.parquet")):
        run = subprocess.run(
            [sys.executable, str(REPO / "scripts" / "bundle.py"), "--db", str(db),
             "--out", str(tmp_path / name), "--as-of", "2026-12-14",
             "--overture-release", OVERTURE_RELEASE, "--addresses", str(addresses)],
            check=True, capture_output=True, text=True)
        checks[name] = ({r["address_check"] for r in read_bundle(tmp_path / name)["bridge"]},
                        run.stderr)
    assert checks["with"][0] == {"confirmed", "adjacent", "far", "no_address_point"}
    assert checks["with"][1] == ""
    assert checks["without"][0] == {""}
    assert "address_check" in checks["without"][1]         # says why the column is empty


# ---- determinism ----------------------------------------------------------------------------

def sample_dataset():
    registry = [
        row("r1", dba="Foreign Cinema", start="1998-06-01", lic="RESTAURANT - OVER 2,000 SQFT"),
        row("r2", dba="Laszlo", start="2014-01-01", end="2020-01-01", lic="Multiple", naics="722511"),
        row("r3", dba="N/A", owner="Owner", admin_closed=True),
        registry_row("r4", AT_B, start="2021-04-01", lic="CATERER"),
        row("r5", dba="Landlord", start="2016-01-01", naics=LANDLORD),
        row("r6", dba="Tartine Bakery", start="2019-01-01", address="2534 Mission St"),
    ]
    places = [place_row("p1", AT_A, "Foreign Cinema", category="restaurant"),
              place_row("p2", AT_A, "Tartine", address="999 Elsewhere St")]
    return registry, BUILDINGS, places


def read_files(out_dir):
    """Every file under `out_dir` as {path relative to it: bytes}, timelines/ files included."""
    out_dir = Path(out_dir)
    return {path.relative_to(out_dir).as_posix(): path.read_bytes()
            for path in sorted(out_dir.rglob("*")) if path.is_file()}


def test_output_is_identical_when_run_twice(tmp_path):
    registry, buildings, places = sample_dataset()
    first = read_files(run_pipeline(tmp_path / "one", registry, buildings, places))
    second = read_files(run_pipeline(tmp_path / "two", registry, buildings, places))
    assert first == second


def test_command_line_area_option_names_the_area_in_meta_json(tmp_path):
    registry, buildings, places = sample_dataset()
    san_francisco = get_area("san-francisco")
    data_dir = tmp_path / "data"
    write_dataset(data_dir, registry, buildings, places, san_francisco)   # sf_*.parquet
    db, out = tmp_path / "work.duckdb", tmp_path / "bundle"
    subprocess.run(
        [sys.executable, str(REPO / "scripts" / "join.py"), "--data-dir", str(data_dir),
         "--db", str(db), "--as-of", "2026-12-14", "--area", "san-francisco"],
        check=True, capture_output=True, text=True)
    subprocess.run(
        [sys.executable, str(REPO / "scripts" / "bundle.py"), "--db", str(db), "--out", str(out),
         "--as-of", "2026-12-14", "--overture-release", OVERTURE_RELEASE,
         "--area", "san-francisco"],
        check=True, capture_output=True, text=True)
    assert read_bundle(out)["meta"]["area"] == "san-francisco"


def test_the_city_area_changes_nothing_but_meta_area_for_mission_data(tmp_path):
    registry, buildings, places = sample_dataset()
    mission = read_files(run_pipeline(tmp_path / "m", registry, buildings, places, area=MISSION))
    city = read_files(run_pipeline(tmp_path / "c", registry, buildings, places,
                                   area=get_area("san-francisco")))
    assert city.keys() == mission.keys()
    for name in city:
        if name != "meta.json":
            assert city[name] == mission[name], name
    assert city["meta.json"] == mission["meta.json"].replace(b'"mission"', b'"san-francisco"')


def test_command_line_scripts_write_every_file_identically_on_every_run(tmp_path):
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
             "--as-of", "2026-12-14", "--overture-release", OVERTURE_RELEASE,
             "--places", str(MISSION.data_file(data_dir, "places"))],
            check=True, capture_output=True, text=True)
        outputs.append(read_files(out))
    assert outputs[0] == outputs[1]
    assert set(outputs[0]) == set(FLAT_FILES) | {"timelines/mission.json"}


# ---- places.json ------------------------------------------------------------------------------

RESTAURANT = ("indian_restaurant", ["food_and_drink", "restaurant", "indian_restaurant"])
PLACES = [
    place_row("p1", AT_A, "Zuni Cafe", taxonomy=RESTAURANT, address="1658 Market St",
              locality="San Francisco", phones=["+14156247559"], websites=["http://zuni.example/"]),
    place_row("p2", AT_B, "Valencia Books", taxonomy=("bookstore", ["shopping", "bookstore"]),
              address=None),
    place_row("p3", AT_B, "Gone For Good", status="permanently_closed"),
    place_row("p4", AT_B, "Not Sure", confidence=0.59),
    place_row("p5", AT_B, "Cafe Ñandú", taxonomy=("cafe", ["food_and_drink", "cafe"]),
              address=None),
]
PLACE_ROWS = [          # by group, then name ignoring case
    [*(round(c, 6) for c in AT_B), 0, "Cafe Ñandú", "Cafe", None, None, None],
    [*(round(c, 6) for c in AT_A), 0, "Zuni Cafe", "Indian Restaurant",
     "1658 Market St, San Francisco", "+14156247559", "http://zuni.example/"],
    [*(round(c, 6) for c in AT_B), 1, "Valencia Books", "Bookstore", None, None, None],
]


def places_bundle(tmp_path, places=PLACES, **options):
    return run_pipeline(tmp_path, [row("r1")], BUILDINGS, places, **options)


def test_places_json_holds_the_open_confident_places_as_rows_of_the_contract(tmp_path):
    parsed = read_bundle(places_bundle(tmp_path))
    assert parsed["places"] == PLACE_ROWS


def test_places_json_is_one_compact_row_per_line_like_search_json(tmp_path):
    out_dir = places_bundle(tmp_path)
    text = (out_dir / "places.json").read_text(encoding="utf-8")
    entries = ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in PLACE_ROWS)
    assert text == "[\n" + entries + "\n]\n"
    assert "Cafe Ñandú" in text                        # UTF-8 as it is, not \u escapes


def test_meta_json_names_the_places_file_its_count_the_confidence_and_the_groups(tmp_path):
    meta = read_bundle(places_bundle(tmp_path))["meta"]
    assert meta["places"] == {"file": "places.json", "count": 3, "min_confidence": 0.6,
                              "groups": GROUPS}
    assert list(meta["places"]) == ["file", "count", "min_confidence", "groups"]


def test_the_places_count_in_meta_json_is_the_number_of_rows(tmp_path):
    parsed = read_bundle(places_bundle(tmp_path))
    assert parsed["meta"]["places"]["count"] == len(parsed["places"])


def test_places_json_is_identical_when_run_twice(tmp_path):
    one = read_files(places_bundle(tmp_path / "one"))
    two = read_files(places_bundle(tmp_path / "two"))
    assert one["places.json"] == two["places.json"] != b""
    assert one == two


def test_places_json_does_not_depend_on_the_order_of_the_places_file(tmp_path):
    forward = read_files(places_bundle(tmp_path / "forward", PLACES))
    backward = read_files(places_bundle(tmp_path / "backward", PLACES[::-1]))
    assert forward["places.json"] == backward["places.json"]


def test_places_json_is_the_same_file_for_the_city_area_as_for_the_mission(tmp_path):
    mission = read_files(places_bundle(tmp_path / "m", area=MISSION))
    city = read_files(places_bundle(tmp_path / "c", area=get_area("san-francisco")))
    assert mission["places.json"] == city["places.json"]
    assert b"Zuni Cafe" in mission["places.json"]


def test_places_do_not_change_the_other_files_of_the_bundle(tmp_path):
    """The places of the Overture file are not tenants: no other file mentions them."""
    few = read_files(places_bundle(tmp_path / "few", PLACES[:1]))
    many = read_files(places_bundle(tmp_path / "many", PLACES))
    assert few["places.json"] != many["places.json"]
    for name in few:
        if name not in ("places.json", "meta.json"):
            assert few[name] == many[name], name


def test_a_bundle_built_without_a_places_file_has_no_places_json_and_no_meta_entry(tmp_path):
    db = run_join(tmp_path, [row("r1")], BUILDINGS, PLACES)
    out_dir = tmp_path / "bundle"
    out_dir.mkdir()
    (out_dir / "places.json").write_text("stale", encoding="utf-8")         # an earlier run's
    meta = bundle.build(db, out_dir, AS_OF, OVERTURE_RELEASE, area=MISSION)
    assert "places" not in meta
    assert "places" not in json.loads((out_dir / "meta.json").read_text(encoding="utf-8"))
    assert not (out_dir / "places.json").exists()


def test_a_missing_places_file_is_an_error_and_nothing_is_written(tmp_path):
    db = run_join(tmp_path, [row("r1")], BUILDINGS)
    with pytest.raises(FileNotFoundError, match="no_such_places.parquet"):
        bundle.build(db, tmp_path / "bundle", AS_OF, OVERTURE_RELEASE, area=MISSION,
                     places=tmp_path / "no_such_places.parquet")
    assert not (tmp_path / "bundle").exists()


def run_bundle_command(tmp_path, *options):
    """join.py then bundle.py on a synthetic Mission dataset with PLACES; the bundle.py process."""
    data_dir = tmp_path / "data"
    write_dataset(data_dir, [row("r1")], BUILDINGS, PLACES)
    db = tmp_path / "work.duckdb"
    subprocess.run(
        [sys.executable, str(REPO / "scripts" / "join.py"), "--data-dir", str(data_dir),
         "--db", str(db), "--as-of", "2026-12-14"], check=True, capture_output=True, text=True)
    return subprocess.run(
        [sys.executable, str(REPO / "scripts" / "bundle.py"), "--db", str(db),
         "--out", str(tmp_path / "bundle"), "--as-of", "2026-12-14",
         "--overture-release", OVERTURE_RELEASE, *options], capture_output=True, text=True)


def test_bundle_command_takes_the_places_file(tmp_path):
    run = run_bundle_command(
        tmp_path, "--places", str(MISSION.data_file(tmp_path / "data", "places")))
    assert run.returncode == 0, run.stderr
    parsed = read_bundle(tmp_path / "bundle")
    assert parsed["places"] == PLACE_ROWS
    assert parsed["meta"]["places"]["count"] == 3


def test_bundle_command_without_the_places_option_writes_no_places_layer(tmp_path):
    run = run_bundle_command(tmp_path)
    assert run.returncode == 0, run.stderr
    assert not (tmp_path / "bundle" / "places.json").exists()
    assert "places" not in read_bundle(tmp_path / "bundle")["meta"]


def test_bundle_command_reports_a_missing_places_file_and_fails(tmp_path):
    run = run_bundle_command(tmp_path, "--places", str(tmp_path / "no_such_places.parquet"))
    assert run.returncode != 0
    assert "no_such_places.parquet" in run.stderr and "Traceback" not in run.stderr
    assert not (tmp_path / "bundle").exists()


# ---- the whole-city layout ------------------------------------------------------------------

CASTRO = "Castro/Upper Market"
AT_C, AT_D = center(2, 0), center(3, 0)
CITY_BUILDINGS = {**BUILDINGS, "b3": square_wkt(*cell(2, 0)), "b4": square_wkt(*cell(3, 0))}
CITY_REGISTRY = [
    # b1 spans two neighborhoods: two Mission tenants and one from Noe Valley, which has no
    # building of its own. One tenant is a landlord (not a storefront).
    registry_row("r1", AT_A, dba="Cafe One", address="100 Valencia St", start="2018-05-01"),
    registry_row("r2", AT_A, dba="Holdings LLC", address="100 Valencia St #4", naics=LANDLORD,
                 start="2016-02-01", end="2019-03-01"),
    registry_row("r3", AT_A, dba="Noe Shop", address="100 Valencia St", start="2020-06-01",
                 hood="Noe Valley"),
    registry_row("r4", AT_B, dba="Old Cinema", address="2534 Mission St", start="2010-01-01",
                 end="2017-04-01", hood=CASTRO),
    registry_row("r5", AT_B, dba="Laszlo", address="2534 Mission St", start="2019-01-01",
                 hood=CASTRO),
    # b3 has no address, and its only tenant is administratively closed
    registry_row("r6", AT_C, dba="Ghost", address=None, start="2021-03-01", admin_closed=True),
    registry_row("r7", AT_D, dba="Corner Bar", address="9 B St", start="2018-09-01", hood=CASTRO),
]


@pytest.fixture(scope="module")
def city(tmp_path_factory):
    out_dir = run_pipeline(tmp_path_factory.mktemp("city"), CITY_REGISTRY, CITY_BUILDINGS)
    return {"dir": out_dir, **read_bundle(out_dir)}


def test_the_bundle_holds_exactly_the_files_of_the_layout(city):
    assert set(read_files(city["dir"])) == set(FLAT_FILES) | {
        "timelines/castro-upper-market.json", "timelines/mission.json"}


def test_the_old_single_files_and_stale_tiles_are_removed_and_stale_timelines_too(tmp_path):
    out_dir = tmp_path / "bundle"
    (out_dir / "timelines").mkdir(parents=True)
    for stale in ("buildings.geojson", "timelines.json", "buildings.pmtiles",
                  "timelines/stale.json", "timelines/noe-valley.json"):
        (out_dir / stale).write_text("{}", encoding="utf-8")
    db = run_join(tmp_path, CITY_REGISTRY, CITY_BUILDINGS)
    bundle.build(db, out_dir, AS_OF, OVERTURE_RELEASE, area=MISSION,
                 places=MISSION.data_file(tmp_path / "data", "places"))
    assert sorted(read_files(out_dir)) == sorted(
        FLAT_FILES + ["timelines/castro-upper-market.json", "timelines/mission.json"])
    assert not any((out_dir / name).exists() for name in OLD_LAYOUT_FILES)
    assert read_files(out_dir) == read_files(run_pipeline(tmp_path / "fresh", CITY_REGISTRY,
                                                          CITY_BUILDINGS))


def test_meta_json_has_the_bbox_of_all_buildings_the_tiles_and_the_neighborhood_count(city):
    assert city["meta"] == {
        "area": "mission",
        "registry_as_of": "2026-12-14",
        "overture_release": OVERTURE_RELEASE,
        "first_year": 2014,
        "last_year": 2026,
        "building_count": 4,
        "tenant_count": 7,
        "bbox": [-122.42, 37.76, -122.4168, 37.7602],
        "tiles": {"file": "buildings.pmtiles", "layer": "buildings", "minzoom": 11, "maxzoom": 16},
        "neighborhood_count": 2,
        "places": PLACES_META_ONE,
    }
    assert list(city["meta"])[-4:] == ["bbox", "tiles", "neighborhood_count", "places"]
    assert city["meta"]["neighborhood_count"] == len(city["neighborhoods"])


def test_neighborhoods_json_is_sorted_by_name_with_the_contract_keys(city):
    assert city["neighborhoods"] == [
        {"slug": "castro-upper-market", "name": CASTRO, "bbox": [-122.419, 37.76, -122.4168, 37.7602],
         "buildings": 2, "tenants": 3, "years": city["neighborhoods"][0]["years"]},
        {"slug": "mission", "name": "Mission", "bbox": [-122.42, 37.76, -122.4178, 37.7602],
         "buildings": 2, "tenants": 4, "years": city["neighborhoods"][1]["years"]},
    ]
    for entry in city["neighborhoods"]:
        assert list(entry) == ["slug", "name", "bbox", "buildings", "tenants", "years"]
        assert [row["year"] for row in entry["years"]] == list(range(2014, 2027))
        assert all(list(row) == ["year", "arrivals", "departures", "storefront_arrivals",
                                 "storefront_departures"] for row in entry["years"])


def test_neighborhood_tenants_and_buildings_sum_to_the_meta_counts(city):
    assert sum(n["tenants"] for n in city["neighborhoods"]) == city["meta"]["tenant_count"]
    assert sum(n["buildings"] for n in city["neighborhoods"]) == city["meta"]["building_count"]


def test_the_years_rows_equal_a_count_made_from_the_timeline_files(city):
    for entry in city["neighborhoods"]:
        tenants = [t for tenants in city["timeline_files"][entry["slug"]].values() for t in tenants]
        assert entry["tenants"] == len(tenants)
        counted = [t for t in tenants if t["status"] != "closed_unknown"]
        for row in entry["years"]:
            year = row["year"]
            assert row == {
                "year": year,
                "arrivals": sum(t["start"] == year for t in counted),
                "departures": sum(t["end"] == year for t in counted),
                "storefront_arrivals": sum(t["start"] == year for t in counted if t["storefront"]),
                "storefront_departures": sum(t["end"] == year for t in counted if t["storefront"]),
            }, (entry["slug"], year)
    # the counts are not all zero, and they separate storefronts from the rest and skip ghosts
    mission = {row["year"]: row for row in city["neighborhoods"][1]["years"]}
    assert (mission[2016]["arrivals"], mission[2016]["storefront_arrivals"]) == (1, 0)   # landlord
    assert (mission[2019]["departures"], mission[2019]["storefront_departures"]) == (1, 0)
    assert (mission[2018]["arrivals"], mission[2018]["storefront_arrivals"]) == (1, 1)
    assert mission[2021]["arrivals"] == 0                           # the closed_unknown ghost
    assert mission[2020]["arrivals"] == 1                           # the Noe Valley tenant of b1


def test_timelines_has_one_file_per_neighborhood_and_every_building_in_exactly_one(city):
    assert sorted(city["timeline_files"]) == ["castro-upper-market", "mission"]
    assert [set(m) for _, m in sorted(city["timeline_files"].items())] == [{"b2", "b4"},
                                                                          {"b1", "b3"}]
    assert set(city["timelines"]) == {f["properties"]["id"] for f in city["features"]}
    assert len(city["timelines"]) == city["meta"]["building_count"]
    assert sum(len(t) for t in city["timelines"].values()) == city["meta"]["tenant_count"]
    for mapping in city["timeline_files"].values():
        assert list(mapping) == sorted(mapping)


def test_a_building_belongs_to_the_neighborhood_most_of_its_tenants_have(city):
    nb = {f["properties"]["id"]: f["properties"]["nb"] for f in city["features"]}
    assert nb == {"b1": "mission", "b2": "castro-upper-market", "b3": "mission",
                  "b4": "castro-upper-market"}
    # all of b1 is in mission.json, its Noe Valley tenant included; Noe Valley has no file or entry
    assert [t["name"] for t in city["timeline_files"]["mission"]["b1"]] == [
        "Holdings LLC", "Cafe One", "Noe Shop"]
    assert "noe-valley" not in city["timeline_files"]
    assert "Noe Valley" not in [n["name"] for n in city["neighborhoods"]]


def test_timeline_files_are_one_building_per_line_with_the_tenants_of_the_contract(city):
    text = (city["dir"] / "timelines" / "mission.json").read_text(encoding="utf-8")
    lines = text.splitlines()
    assert lines[0] == "{" and lines[-1] == "}" and text.endswith("}\n")
    assert [line.split(":", 1)[0] for line in lines[1:-1]] == ['"b1"', '"b3"']
    for tenants in city["timelines"].values():
        assert all(list(t) == TENANT_KEYS for t in tenants)


def test_features_carry_nb_cx_cy_after_the_year_codes_one_per_line(city):
    assert [f["properties"]["id"] for f in city["features"]] == ["b1", "b2", "b3", "b4"]
    expected_center = {"b1": (-122.4199, 37.7601), "b2": (-122.4189, 37.7601),
                       "b3": (-122.4179, 37.7601), "b4": (-122.4169, 37.7601)}
    for feature in city["features"]:
        props = feature["properties"]
        assert list(props)[-3:] == ["nb", "cx", "cy"]
        assert (props["cx"], props["cy"]) == expected_center[props["id"]]
        assert props["n"] == len(city["timelines"][props["id"]])
        assert all(f"y{y}" in props and f"s{y}" in props for y in range(2014, 2027))
        assert feature["geometry"]["type"] == "Polygon"
    lines = (city["dir"] / "buildings.geojsonl").read_text(encoding="utf-8").splitlines()
    assert len(lines) == 4 and all(json.loads(line)["type"] == "Feature" for line in lines)


def test_year_codes_ignore_the_neighborhood_of_the_tenants(city):
    props = props_by_id(city)["b1"]
    assert nonzero(codes(props)) == {2016: 1, 2018: 1, 2019: 2, 2020: 1}
    assert nonzero(storefront_codes(props)) == {2018: 1, 2020: 1}
    assert props["ns"] == 2


def test_search_has_one_row_per_building_with_an_address_sorted_by_label_then_id(city):
    # b3 has no address, so it has no row; b1's label is its address without the unit
    assert city["search"] == [
        ["100 Valencia St", "b1", "mission", -122.4199, 37.7601],
        ["2534 Mission St", "b2", "castro-upper-market", -122.4189, 37.7601],
        ["9 B St", "b4", "castro-upper-market", -122.4169, 37.7601],
    ]


def test_search_json_has_no_row_for_a_building_without_a_usable_address(city):
    assert "b3" not in {row[1] for row in city["search"]}
    assert city["timelines"]["b3"][0]["address"] == ""


def test_bridge_csv_keeps_its_header_and_one_row_per_tenant(city):
    assert (city["dir"] / "bridge.csv").read_text(encoding="utf-8").splitlines()[0] == BRIDGE_HEADER
    assert [r["uniqueid"] for r in city["bridge"]] == [f"r{n}" for n in range(1, 8)]
    assert len(city["bridge"]) == city["meta"]["tenant_count"]


def test_every_file_of_the_layout_is_identical_when_run_twice(tmp_path):
    one = read_files(run_pipeline(tmp_path / "one", CITY_REGISTRY, CITY_BUILDINGS))
    two = read_files(run_pipeline(tmp_path / "two", CITY_REGISTRY, CITY_BUILDINGS))
    assert len(one) == len(FLAT_FILES) + 2
    assert one == two


def test_a_building_whose_tenants_tie_on_neighborhood_takes_the_name_that_sorts_first(tmp_path):
    registry = [row("r1", hood="Mission"), row("r2", hood=CASTRO)]
    parsed = make_bundle(tmp_path, registry)
    assert props_by_id(parsed)["b1"]["nb"] == "castro-upper-market"
    assert [n["name"] for n in parsed["neighborhoods"]] == [CASTRO]


def test_two_neighborhood_names_with_the_same_slug_fail_the_bundle(tmp_path):
    registry = [row("r1", hood="Castro/Upper Market"),
                registry_row("r2", AT_B, hood="Castro Upper Market")]
    db = run_join(tmp_path, registry, BUILDINGS)
    with pytest.raises(ValueError) as error:
        bundle.build(db, tmp_path / "bundle", AS_OF, OVERTURE_RELEASE, area=MISSION)
    assert "Castro/Upper Market" in str(error.value) and "Castro Upper Market" in str(error.value)
    assert not (tmp_path / "bundle").exists()                # nothing was written


def test_a_building_whose_tenants_have_no_neighborhood_name_is_an_error_naming_it(tmp_path):
    registry = [row("r1", hood="Mission"), registry_row("r2", AT_B, hood="   ")]
    db = run_join(tmp_path, registry, BUILDINGS)
    with pytest.raises(ValueError) as error:
        bundle.build(db, tmp_path / "bundle", AS_OF, OVERTURE_RELEASE, area=MISSION)
    assert "b2" in str(error.value)


def test_a_bundle_with_no_building_is_an_error(tmp_path):
    db = run_join(tmp_path, [registry_row("far", (-122.41, 37.765))], BUILDINGS)
    with pytest.raises(ValueError, match="no registry row matched a building"):
        bundle.build(db, tmp_path / "bundle", AS_OF, OVERTURE_RELEASE, area=MISSION)


def test_command_line_reports_a_slug_collision_and_fails(tmp_path):
    data_dir = tmp_path / "data"
    registry = [row("r1", hood="Castro/Upper Market"),
                registry_row("r2", AT_B, hood="Castro Upper Market")]
    write_dataset(data_dir, registry, BUILDINGS)
    db = tmp_path / "work.duckdb"
    subprocess.run(
        [sys.executable, str(REPO / "scripts" / "join.py"), "--data-dir", str(data_dir),
         "--db", str(db), "--as-of", "2026-12-14"], check=True, capture_output=True, text=True)
    run = subprocess.run(
        [sys.executable, str(REPO / "scripts" / "bundle.py"), "--db", str(db),
         "--out", str(tmp_path / "bundle"), "--as-of", "2026-12-14",
         "--overture-release", OVERTURE_RELEASE], capture_output=True, text=True)
    assert run.returncode != 0
    assert "same slug" in run.stderr and "Traceback" not in run.stderr
