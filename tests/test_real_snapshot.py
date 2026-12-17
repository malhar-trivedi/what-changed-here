"""Integration test: the whole pipeline on the real Mission snapshot in data/."""
import re
import shutil
from collections import Counter
from pathlib import Path

import pytest

import bundle
import join
import places
from areas import get_area
from helpers import AS_OF, MISSION, OVERTURE_RELEASE, read_bundle

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
SNAPSHOT_FILES = ["registry.csv", "mission_buildings.parquet", "mission_places.parquet"]
MISSING = [name for name in SNAPSHOT_FILES if not (DATA_DIR / name).exists()]
ADDRESSES = DATA_DIR / "mission_addresses.parquet"
SF_PLACES = get_area("san-francisco").data_file(DATA_DIR, "places")

pytestmark = pytest.mark.skipif(
    bool(MISSING), reason=f"real snapshot not available: {MISSING} missing from {DATA_DIR}"
)


@pytest.fixture(scope="module")
def real(tmp_path_factory):
    work = tmp_path_factory.mktemp("real")
    join.run(DATA_DIR, work / "work.duckdb", AS_OF, MISSION)
    bundle.build(work / "work.duckdb", work / "bundle", AS_OF, OVERTURE_RELEASE, ADDRESSES,
                 area=MISSION, places=MISSION.data_file(DATA_DIR, "places"))
    return read_bundle(work / "bundle")


@pytest.fixture(scope="module")
def real_city(tmp_path_factory):
    """The city area on throwaway copies of the Mission files named sf_*.parquet.

    This proves the pipeline runs end to end under the san-francisco area and its file names (the
    registry is the real one, linked rather than copied), not that the data covers the city.
    """
    area = get_area("san-francisco")
    work = tmp_path_factory.mktemp("real_city")
    data = work / "data"
    data.mkdir()
    (data / "registry.csv").symlink_to(DATA_DIR / "registry.csv")
    for theme in ("buildings", "places", "addresses"):
        if MISSION.data_file(DATA_DIR, theme).exists():     # addresses are optional, as in `real`
            shutil.copy(MISSION.data_file(DATA_DIR, theme), area.data_file(data, theme))
    join.run(data, work / "work.duckdb", AS_OF, area)
    bundle.build(work / "work.duckdb", work / "bundle", AS_OF, OVERTURE_RELEASE,
                 area.data_file(data, "addresses"), area=area,
                 places=area.data_file(data, "places"))
    return read_bundle(work / "bundle")


def buildings_with_address(timelines, prefix):
    """Ids of the buildings holding a tenant whose address starts with `prefix`."""
    wanted = prefix.lower()
    return [bid for bid, tenants in timelines.items()
            if any(t["address"].lower().startswith(wanted) for t in tenants)]


def tenants_matching(timeline, pattern):
    return [t for t in timeline if re.search(pattern, t["name"], re.IGNORECASE)]


def test_meta_json_fields(real):
    meta = real["meta"]
    assert (meta["area"], meta["registry_as_of"], meta["overture_release"]) == (
        "mission", "2026-12-14", "2026-11-18.0")
    assert (meta["first_year"], meta["last_year"]) == (2014, 2026)
    assert 5300 <= meta["building_count"] <= 5500        # feasibility found 5,384
    assert 24500 <= meta["tenant_count"] <= 25104        # feasibility matched 24,829
    assert meta["building_count"] == len(real["features"]) == len(real["timelines"])
    assert meta["tenant_count"] == sum(len(v) for v in real["timelines"].values())


def test_the_city_area_runs_end_to_end_and_keeps_every_mission_match(real, real_city):
    assert real_city["meta"]["area"] == "san-francisco"
    # The Mission box lies inside the city box, so the city scope holds every Mission row, and a
    # row's building and place links do not depend on the other rows.
    assert real_city["meta"]["building_count"] >= real["meta"]["building_count"]
    assert real_city["meta"]["tenant_count"] >= real["meta"]["tenant_count"]
    city_rows = {r["uniqueid"]: r for r in real_city["bridge"]}
    assert all(city_rows.get(r["uniqueid"]) == r for r in real["bridge"])


def test_every_feature_has_n_all_year_codes_and_the_tile_properties(real):
    required = ({"id", "n", "ns", "nb", "cx", "cy"} | {f"y{y}" for y in range(2014, 2027)}
                | {f"s{y}" for y in range(2014, 2027)})
    for feature in real["features"]:
        props = feature["properties"]
        assert set(props) == required
        assert all(props[f"y{y}"] in (0, 1, 2, 3) for y in range(2014, 2027))
        assert all(props[f"s{y}"] in (0, 1, 2, 3) for y in range(2014, 2027))
        assert props["n"] == len(real["timelines"][props["id"]])
        assert feature["geometry"]["type"] in ("Polygon", "MultiPolygon")


def test_timeline_keys_equal_the_feature_ids(real):
    ids = [f["properties"]["id"] for f in real["features"]]
    assert ids == sorted(ids)
    assert set(real["timelines"]) == set(ids)         # read_bundle fails on an id in two files


def test_year_codes_agree_with_the_timelines(real):
    """Recompute every code from the published timelines, as the contract defines them."""
    for feature in real["features"]:
        props = feature["properties"]
        counted = [t for t in real["timelines"][props["id"]] if t["status"] != "closed_unknown"]
        arrivals = {t["start"] for t in counted}
        departures = {t["end"] for t in counted}
        for year in range(2014, 2027):
            expected = (1 if year in arrivals else 0) + (2 if year in departures else 0)
            assert props[f"y{year}"] == expected, (props["id"], year)


def test_the_place_link_checks_leave_the_counts_of_the_snapshot_unchanged(real):
    """The checks change which rows link to a place, never how many rows or buildings there are."""
    assert (real["meta"]["building_count"], real["meta"]["tenant_count"]) == (5385, 24829)


def test_bridge_has_one_row_per_tenant(real):
    uniqueids = [r["uniqueid"] for r in real["bridge"]]
    assert len(uniqueids) == real["meta"]["tenant_count"]
    assert uniqueids == sorted(uniqueids) and len(set(uniqueids)) == len(uniqueids)


def test_the_biggest_building_is_the_multi_tenant_one_at_3150_18th_st(real):
    timelines = real["timelines"]
    candidates = buildings_with_address(timelines, "3150 18th St")
    assert candidates, "no tenant at 3150 18th St"
    biggest = max(candidates, key=lambda bid: len(timelines[bid]))
    assert len(timelines[biggest]) > 500                 # feasibility found 559


def test_foreign_cinema_and_laszlo_at_2534_mission_st(real):
    timelines = real["timelines"]
    candidates = buildings_with_address(timelines, "2534 Mission St")
    assert any(
        any(t["start"] == 1998 for t in tenants_matching(timelines[bid], "Foreign Cinema"))
        and any(t["start"] == 2014 for t in tenants_matching(timelines[bid], "Laszlo"))
        for bid in candidates
    )


def test_fourbarrel_at_375_valencia(real):
    timelines = real["timelines"]
    assert any(
        any(t["start"] == 2007 for t in tenants_matching(timelines[bid], "Fourbarrel"))
        for bid in buildings_with_address(timelines, "375 Valencia")
    )


def test_la_taqueria_at_2889_mission_st(real):
    timelines = real["timelines"]
    assert any(
        any(t["start"] == 1981 and t["status"] == "open"
            for t in tenants_matching(timelines[bid], "La Taqueria"))
        for bid in buildings_with_address(timelines, "2889 Mission St")
    )


def test_every_tenant_has_a_type_key_holding_a_label_or_null(real):
    tenants = [t for timeline in real["timelines"].values() for t in timeline]
    assert all("type" in t for t in tenants)
    assert all(t["type"] is None or (isinstance(t["type"], str) and t["type"]) for t in tenants)
    # a label, never a raw code
    assert not any(t["type"] and re.fullmatch(r"[\d\s.]+", t["type"]) for t in tenants)


def test_about_four_in_ten_tenants_have_a_type(real):
    tenants = [t for timeline in real["timelines"].values() for t in timeline]
    share = sum(t["type"] is not None for t in tenants) / len(tenants)
    assert 0.35 <= share <= 0.45, share                  # measured: roughly 39%


def test_foreign_cinema_at_2534_mission_st_has_a_type(real):
    timelines = real["timelines"]
    cinemas = [t for bid in buildings_with_address(timelines, "2534 Mission St")
               for t in tenants_matching(timelines[bid], "Foreign Cinema")]
    assert cinemas
    assert all(t["type"] for t in cinemas)


# ---- storefront, place status and the storefront year codes -----------------------------------

def all_tenants(real):
    return [t for timeline in real["timelines"].values() for t in timeline]


def test_between_a_quarter_and_a_third_of_the_tenants_are_not_storefronts(real):
    tenants = all_tenants(real)
    assert all(isinstance(t["storefront"], bool) for t in tenants)
    share = sum(not t["storefront"] for t in tenants) / len(tenants)
    assert 0.25 <= share <= 0.34, share                  # measured: 31.2%


def test_the_559_tenant_building_is_mostly_unit_level_registrations(real):
    [big] = [tenants for tenants in real["timelines"].values() if len(tenants) == 559]
    storefronts = sum(t["storefront"] for t in big)
    # measured: 206 of 559. The rule of the contract only knows '#' and the unit words, so the
    # bare unit numbers ("3150 18th St 249") stay storefronts; the rest is what it filters out.
    assert 150 <= storefronts <= 260, storefronts


def test_ns_counts_the_storefront_tenants_of_every_building(real):
    for feature in real["features"]:
        props = feature["properties"]
        assert props["ns"] == sum(t["storefront"] for t in real["timelines"][props["id"]])
        assert props["ns"] <= props["n"]


def test_storefront_codes_are_a_subset_of_the_year_codes_in_every_building(real):
    for feature in real["features"]:
        props = feature["properties"]
        for year in range(2014, 2027):
            assert props[f"s{year}"] & ~props[f"y{year}"] == 0, (props["id"], year)


def test_storefront_codes_agree_with_the_timelines(real):
    """Recompute every s<year> from the published storefront tenants, as the contract defines it."""
    for feature in real["features"]:
        props = feature["properties"]
        counted = [t for t in real["timelines"][props["id"]]
                   if t["storefront"] and t["status"] != "closed_unknown"]
        arrivals = {t["start"] for t in counted}
        departures = {t["end"] for t in counted}
        for year in range(2014, 2027):
            expected = (1 if year in arrivals else 0) + (2 if year in departures else 0)
            assert props[f"s{year}"] == expected, (props["id"], year)


def test_place_status_is_open_or_permanently_closed_and_only_on_linked_tenants(real):
    tenants = all_tenants(real)
    assert {t["place_status"] for t in tenants} <= {None, "open", "permanently_closed"}
    assert all(t["place"] for t in tenants if t["place_status"])
    assert any(t["place_status"] == "open" for t in tenants)
    assert any(t["place_status"] == "permanently_closed" for t in tenants)


def test_every_linked_tenant_is_a_storefront(real):
    assert all(t["storefront"] for t in all_tenants(real) if t["place"])


def test_bridge_address_agrees_is_filled_exactly_for_the_linked_rows(real):
    for row in real["bridge"]:
        if row["place_gers_id"]:
            assert row["address_agrees"] in ("yes", "no"), row
            if float(row["score"]) < 0.95:
                assert row["address_agrees"] == "yes", row     # a lower score needs the address
        else:
            assert row["address_agrees"] == "" and row["score"] == "", row
    assert any(r["address_agrees"] == "no" for r in real["bridge"])
    assert any(r["address_agrees"] == "yes" for r in real["bridge"])


# ---- the whole-city layout ---------------------------------------------------------------------

def test_every_building_has_an_nb_that_is_a_neighborhood_slug_with_its_timeline_file(real):
    slugs = {n["slug"] for n in real["neighborhoods"]}
    for feature in real["features"]:
        props = feature["properties"]
        assert props["nb"] in slugs, props["id"]
        assert props["id"] in real["timeline_files"][props["nb"]], props["id"]


def test_neighborhood_counts_agree_with_meta_and_the_timeline_files(real):
    meta, neighborhoods = real["meta"], real["neighborhoods"]
    assert sum(n["tenants"] for n in neighborhoods) == meta["tenant_count"] == 24829
    assert sum(n["buildings"] for n in neighborhoods) == meta["building_count"]
    assert meta["neighborhood_count"] == len(neighborhoods) == len(real["timeline_files"])
    assert meta["neighborhood_count"] > 1                       # the Mission area spans several
    assert [n["name"] for n in neighborhoods] == sorted(n["name"] for n in neighborhoods)
    assert {n["slug"] for n in neighborhoods} == set(real["timeline_files"])
    for n in neighborhoods:
        mapping = real["timeline_files"][n["slug"]]
        assert n["buildings"] == len(mapping)
        assert n["tenants"] == sum(len(tenants) for tenants in mapping.values())


def test_every_building_with_an_address_is_in_search_json_and_no_other(real):
    labels = {row[1]: row for row in real["search"]}
    assert len(labels) == len(real["search"])                    # one row per building
    for building, tenants in real["timelines"].items():
        addresses = [t["address"].strip() for t in tenants if t["address"].strip()]
        assert (building in labels) == bool(addresses), building
    assert real["search"] == sorted(real["search"], key=lambda r: (r[0].lower(), r[1]))
    assert len(real["search"]) > 0.9 * real["meta"]["building_count"]


def test_search_rows_point_at_the_building_and_its_neighborhood(real):
    centers = {f["properties"]["id"]: f["properties"] for f in real["features"]}
    for label, building, nb, cx, cy in real["search"]:
        props = centers[building]
        assert (nb, cx, cy) == (props["nb"], props["cx"], props["cy"])
        assert label in {t["address"].strip() for t in real["timelines"][building]}


def test_the_yearly_counts_over_the_neighborhoods_equal_a_count_from_the_timeline_files(real):
    tenants = [t for timeline in real["timelines"].values() for t in timeline
               if t["status"] != "closed_unknown"]
    for year in range(2014, 2027):
        totals = {key: sum(row[key] for n in real["neighborhoods"] for row in n["years"]
                           if row["year"] == year)
                  for key in ("arrivals", "departures", "storefront_arrivals",
                              "storefront_departures")}
        assert totals == {
            "arrivals": sum(t["start"] == year for t in tenants),
            "departures": sum(t["end"] == year for t in tenants),
            "storefront_arrivals": sum(t["start"] == year and t["storefront"] for t in tenants),
            "storefront_departures": sum(t["end"] == year and t["storefront"] for t in tenants),
        }, year
    assert all([row["year"] for row in n["years"]] == list(range(2014, 2027))
               for n in real["neighborhoods"])


def test_the_bboxes_contain_the_buildings_and_their_centers(real):
    west, south, east, north = real["meta"]["bbox"]
    assert west < east and south < north
    bbox = {n["slug"]: n["bbox"] for n in real["neighborhoods"]}
    for feature in real["features"]:
        props = feature["properties"]
        assert west <= props["cx"] <= east and south <= props["cy"] <= north
        w, s, e, n = bbox[props["nb"]]
        assert w <= props["cx"] <= e and s <= props["cy"] <= n


# ---- address check ----------------------------------------------------------------------------

needs_addresses = pytest.mark.skipif(
    not ADDRESSES.exists(), reason=f"Overture addresses file not available: {ADDRESSES} missing")


@needs_addresses
def test_every_bridge_row_has_one_of_the_four_address_checks(real):
    assert len(real["bridge"]) == real["meta"]["tenant_count"]
    assert {r["address_check"] for r in real["bridge"]} <= {
        "confirmed", "adjacent", "far", "no_address_point"}
    assert all(r["address_check"] for r in real["bridge"])


@needs_addresses
def test_address_check_shares_of_the_snapshot(real):
    counts = Counter(r["address_check"] for r in real["bridge"])
    share = {check: counts[check] / len(real["bridge"]) for check in counts}
    # measured: 81.4% confirmed, 11.9% adjacent, 0.5% far, 6.2% no address point
    assert 0.78 <= share["confirmed"] <= 0.85, share
    assert 0.09 <= share["adjacent"] <= 0.15, share
    assert 0 < share["far"] <= 0.015, share
    assert 0.04 <= share["no_address_point"] <= 0.09, share


@needs_addresses
def test_rows_inside_their_building_are_confirmed_more_often_than_nearest_matches(real):
    def confirmed_share(method):
        rows = [r for r in real["bridge"] if r["match_method"] == method]
        return sum(r["address_check"] == "confirmed" for r in rows) / len(rows)
    inside, nearest = confirmed_share("building_inside"), confirmed_share("building_nearest_15m")
    # measured: 91.3% and 30.9%
    assert inside > 0.85 and 0.2 < nearest < 0.4, (inside, nearest)


# ---- places.json -------------------------------------------------------------------------------

GROUPS = ["Food & Drink", "Shopping", "Arts & Sights", "Parks & Recreation", "Everything else"]


def group_counts(rows):
    return [sum(row[2] == group for row in rows) for group in range(len(GROUPS))]


def test_the_mission_places_json_and_its_meta_entry(real):
    rows = real["places"]
    # measured: 4,226 of the 5,995 Mission places are open with confidence at least 0.6
    assert real["meta"]["places"] == {"file": "places.json", "count": 4226,
                                      "min_confidence": 0.6, "groups": GROUPS}
    assert len(rows) == 4226
    assert group_counts(rows) == [754, 582, 208, 158, 2524]


def test_every_mission_place_row_has_the_eight_fields_of_the_contract(real):
    for row in real["places"]:
        assert len(row) == 8
        lon, lat, group, name, category, address, phone, website = row
        assert -123 < lon < -122 and 37 < lat < 38
        assert group in range(5) and name and name == name.strip()
        assert category is None or (category and category == category.strip() and "_" not in category)
        assert address is None or (address and address == address.strip())
        assert phone is None or phone.startswith("+")
        assert website is None or (website and website == website.strip())


def test_the_mission_place_rows_are_sorted_by_group_name_lon_lat(real):
    rows = real["places"]
    keys = [(r[2], r[3].lower(), r[0], r[1]) for r in rows]
    assert keys == sorted(keys)


needs_city_places = pytest.mark.skipif(
    not SF_PLACES.exists(), reason=f"Overture city places file not available: {SF_PLACES} missing")


@needs_city_places
def test_the_city_places_give_53211_rows_with_the_measured_group_counts():
    rows = places.place_rows(SF_PLACES)
    assert len(rows) == 53211                    # the Overture release 2026-11-18.0
    assert group_counts(rows) == [7033, 4848, 1981, 1597, 37752]
    # measured: 42,319 with a phone, 43,372 with a website (729 empty website strings are null)
    assert sum(row[6] is not None for row in rows) == 42319
    assert sum(row[7] is not None for row in rows) == 43372
    assert 7_500_000 < len(bundle.to_json(rows).encode("utf-8")) < 8_000_000   # about 7.8 MB raw
