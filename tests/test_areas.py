"""The areas the pipeline can build: the Mission (dev and test data) and the whole city."""
import subprocess
import sys
from dataclasses import FrozenInstanceError
from pathlib import Path

import pytest

from areas import AREAS, Area, get_area

SCRIPT = Path(__file__).resolve().parent.parent / "scripts" / "areas.py"


def test_mission_area_has_the_mission_bbox_and_prefix():
    assert get_area("mission") == Area("mission", "mission", (-122.428, 37.747, -122.403, 37.770))


def test_san_francisco_area_has_the_city_bbox_and_the_sf_prefix():
    assert get_area("san-francisco") == Area(
        "san-francisco", "sf", (-122.5200, 37.7000, -122.3500, 37.8350))


def test_the_known_areas_are_the_mission_and_the_city_keyed_by_name():
    assert set(AREAS) == {"mission", "san-francisco"}
    assert all(key == area.name for key, area in AREAS.items())


@pytest.mark.parametrize("area", AREAS.values(), ids=list(AREAS))
def test_bbox_is_west_south_east_north(area):
    west, south, east, north = area.bbox
    assert west < east and south < north


def test_the_city_bbox_contains_the_mission_bbox():
    mission_w, mission_s, mission_e, mission_n = get_area("mission").bbox
    city_w, city_s, city_e, city_n = get_area("san-francisco").bbox
    assert city_w <= mission_w and city_s <= mission_s
    assert mission_e <= city_e and mission_n <= city_n


def test_unknown_area_raises_value_error_naming_the_known_ones():
    with pytest.raises(ValueError) as error:
        get_area("nope")
    message = str(error.value)
    assert "nope" in message and "mission" in message and "san-francisco" in message


def test_an_area_cannot_be_changed():
    with pytest.raises(FrozenInstanceError):
        get_area("mission").prefix = "other"


def test_data_file_is_prefix_underscore_theme_in_the_data_dir():
    assert get_area("mission").data_file(Path("data"), "addresses") == Path(
        "data/mission_addresses.parquet")
    assert get_area("san-francisco").data_file(Path("d"), "buildings") == Path(
        "d/sf_buildings.parquet")


def test_command_line_prints_the_file_prefix_for_the_makefile():
    def prefix_of(name):
        run = subprocess.run([sys.executable, str(SCRIPT), name], capture_output=True, text=True)
        return run.returncode, run.stdout.strip(), run.stderr

    assert prefix_of("mission")[:2] == (0, "mission")
    assert prefix_of("san-francisco")[:2] == (0, "sf")
    code, out, err = prefix_of("nope")
    assert code != 0 and out == ""
    assert "mission" in err and "san-francisco" in err


# ---- the two docs lines that named the Mission only or a number the run disproved --------------

DOCS = Path(__file__).resolve().parent.parent / "docs"


def test_the_bundle_contract_names_the_addresses_file_of_any_area_by_its_prefix():
    contract = (DOCS / "bundle-contract.md").read_text(encoding="utf-8")
    assert "data/<prefix>_addresses.parquet" in contract
    assert "data/mission_addresses.parquet" not in contract
    assert {area.prefix for area in AREAS.values()} == {"mission", "sf"}


def test_the_m4_plan_corrects_the_count_the_tippecanoe_proof_claimed():
    """The proof said all 5,385 buildings are kept; the run found 5,372 at zoom 11 without the flag."""
    plan = (DOCS / "plan-m4.md").read_text(encoding="utf-8")
    claim = next(line for line in plan.splitlines() if "keeps all 5,385 buildings" in line)
    assert "5,372" in claim and "--no-tiny-polygon-reduction" in claim
