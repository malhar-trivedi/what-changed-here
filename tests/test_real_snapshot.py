"""Integration test: the whole pipeline on the real Mission snapshot in data/."""
import re
from pathlib import Path

import pytest

import bundle
import join
from helpers import AS_OF, OVERTURE_RELEASE, read_bundle

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
SNAPSHOT_FILES = ["registry.csv", "mission_buildings.parquet", "mission_places.parquet"]
MISSING = [name for name in SNAPSHOT_FILES if not (DATA_DIR / name).exists()]

pytestmark = pytest.mark.skipif(
    bool(MISSING), reason=f"real snapshot not available: {MISSING} missing from {DATA_DIR}"
)


@pytest.fixture(scope="module")
def real(tmp_path_factory):
    work = tmp_path_factory.mktemp("real")
    join.run(DATA_DIR, work / "work.duckdb", AS_OF)
    bundle.build(work / "work.duckdb", work / "bundle", AS_OF, OVERTURE_RELEASE)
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
    assert meta["building_count"] == len(real["geojson"]["features"]) == len(real["timelines"])
    assert meta["tenant_count"] == sum(len(v) for v in real["timelines"].values())


def test_every_feature_has_n_and_all_year_codes(real):
    required = {"id", "n"} | {f"y{y}" for y in range(2014, 2027)}
    for feature in real["geojson"]["features"]:
        props = feature["properties"]
        assert set(props) == required
        assert all(props[f"y{y}"] in (0, 1, 2, 3) for y in range(2014, 2027))
        assert props["n"] == len(real["timelines"][props["id"]])
        assert feature["geometry"]["type"] in ("Polygon", "MultiPolygon")


def test_timeline_keys_equal_the_feature_ids(real):
    ids = [f["properties"]["id"] for f in real["geojson"]["features"]]
    assert ids == sorted(ids)
    assert set(real["timelines"]) == set(ids)


def test_year_codes_agree_with_the_timelines(real):
    """Recompute every code from the published timelines, as the contract defines them."""
    for feature in real["geojson"]["features"]:
        props = feature["properties"]
        counted = [t for t in real["timelines"][props["id"]] if t["status"] != "closed_unknown"]
        arrivals = {t["start"] for t in counted}
        departures = {t["end"] for t in counted}
        for year in range(2014, 2027):
            expected = (1 if year in arrivals else 0) + (2 if year in departures else 0)
            assert props[f"y{year}"] == expected, (props["id"], year)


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
