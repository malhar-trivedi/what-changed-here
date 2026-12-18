"""The Overture extract script: the commands it builds and which downloads it skips.

Nothing here touches the network: main gets a fake runner in place of subprocess.run.
"""
import inspect
import json
import subprocess
from pathlib import Path

import pytest

from areas import get_area
from extract_overture import build_commands, main, needs_download

REPO_ROOT = Path(__file__).resolve().parent.parent
MISSION = get_area("mission")
CITY = get_area("san-francisco")
RELEASE = "2026-11-18.0"
THEMES = {"buildings": "building", "places": "place", "addresses": "address"}


def bbox_state(area):
    west, south, east, north = area.bbox
    return {"xmin": west, "ymin": south, "xmax": east, "ymax": north}


def write_download(output, area, release=RELEASE, type_="building", bbox="from_area"):
    """An output file and the .state file overturemaps writes next to it."""
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_bytes(b"parquet")
    state = {
        "last_release": release, "last_run": "2026-12-15T18:55:24.752009+00:00",
        "theme": "buildings", "type": type_,
        "bbox": bbox_state(area) if bbox == "from_area" else bbox,
        "backend": "geoparquet", "output": str(output),
    }
    Path(f"{output}.state").write_text(json.dumps(state, indent=2), encoding="utf-8")


class FakeRunner:
    """Stands in for subprocess.run: records the commands, fails the ones named in `fail`."""

    def __init__(self, fail=(), missing=False):
        self.calls, self.fail, self.missing = [], set(fail), missing

    def __call__(self, command):
        self.calls.append(command)
        if self.missing:
            raise FileNotFoundError(command[0])
        failed = any(f"_{theme}.parquet" in command[-1] for theme in self.fail)
        return subprocess.CompletedProcess(command, 3 if failed else 0)

    def themes(self):
        return [next(t for t in THEMES if f"_{t}.parquet" in command[-1]) for command in self.calls]


def run_main(tmp_path, *args, runner=None, area="san-francisco"):
    runner = runner or FakeRunner()
    code = main(["--area", area, "--release", RELEASE, "--data-dir", str(tmp_path / "data"),
                 *args], runner=runner)
    return code, runner


# ---- build_commands -------------------------------------------------------------------------

def test_the_city_commands_are_buildings_places_addresses_with_the_exact_flags(tmp_path):
    commands = build_commands(CITY, RELEASE, tmp_path)
    assert commands == [
        ["overturemaps", "download", "--bbox=-122.52,37.7,-122.35,37.835", "-f", "geoparquet",
         "-t", theme_type, "-r", RELEASE, "-o", str(tmp_path / f"sf_{theme}.parquet")]
        for theme, theme_type in THEMES.items()
    ]


def test_the_mission_commands_name_the_mission_files_and_bbox():
    commands = build_commands(MISSION, RELEASE, Path("data"))
    assert commands[2] == [
        "overturemaps", "download", "--bbox=-122.428,37.747,-122.403,37.77", "-f", "geoparquet",
        "-t", "address", "-r", RELEASE, "-o", "data/mission_addresses.parquet"]
    assert [c[-1] for c in commands] == [
        "data/mission_buildings.parquet", "data/mission_places.parquet",
        "data/mission_addresses.parquet"]


def test_themes_can_be_chosen_and_keep_the_order_given(tmp_path):
    commands = build_commands(CITY, RELEASE, tmp_path, themes=("addresses", "buildings"))
    assert [c[c.index("-t") + 1] for c in commands] == ["address", "building"]


def test_an_unknown_theme_is_a_value_error_naming_the_known_ones(tmp_path):
    with pytest.raises(ValueError) as error:
        build_commands(CITY, RELEASE, tmp_path, themes=("roads",))
    assert "roads" in str(error.value) and "buildings" in str(error.value)


# ---- needs_download -------------------------------------------------------------------------

def check(output, area=CITY, release=RELEASE, theme="buildings"):
    return needs_download(Path(f"{output}.state"), area, release, theme, output)


def test_no_download_is_needed_when_the_output_and_its_state_match(tmp_path):
    output = tmp_path / "sf_buildings.parquet"
    write_download(output, CITY)
    assert check(output) is False


def test_a_download_is_needed_when_the_output_is_missing(tmp_path):
    output = tmp_path / "sf_buildings.parquet"
    write_download(output, CITY)
    output.unlink()
    assert check(output) is True


def test_a_download_is_needed_when_the_state_is_missing(tmp_path):
    output = tmp_path / "sf_buildings.parquet"
    write_download(output, CITY)
    Path(f"{output}.state").unlink()
    assert check(output) is True


def test_a_download_is_needed_when_the_release_differs(tmp_path):
    output = tmp_path / "sf_buildings.parquet"
    write_download(output, CITY, release="2026-10-21.0")
    assert check(output) is True


def test_a_download_is_needed_when_the_state_is_for_another_theme_type(tmp_path):
    output = tmp_path / "sf_buildings.parquet"
    write_download(output, CITY, type_="place")
    assert check(output) is True


def test_the_state_type_is_matched_to_the_theme_asked_for(tmp_path):
    output = tmp_path / "sf_places.parquet"
    write_download(output, CITY, type_="place")
    assert check(output, theme="places") is False


def test_a_download_is_needed_when_the_bbox_differs(tmp_path):
    output = tmp_path / "sf_buildings.parquet"
    write_download(output, MISSION)
    assert check(output) is True


@pytest.mark.parametrize("corner", ["xmin", "ymin", "xmax", "ymax"])
def test_a_download_is_needed_when_any_one_corner_of_the_bbox_differs(tmp_path, corner):
    output = tmp_path / "sf_buildings.parquet"
    bbox = bbox_state(CITY)
    bbox[corner] += 0.001
    write_download(output, CITY, bbox=bbox)
    assert check(output) is True


@pytest.mark.parametrize(
    "content", ["", "not json", "[]", "{}", '{"last_release": "2026-11-18.0"}'])
def test_a_download_is_needed_when_the_state_is_unreadable_or_incomplete(tmp_path, content):
    output = tmp_path / "sf_buildings.parquet"
    write_download(output, CITY)
    Path(f"{output}.state").write_text(content, encoding="utf-8")
    assert check(output) is True


def test_a_download_is_needed_when_the_state_has_no_bbox(tmp_path):
    output = tmp_path / "sf_buildings.parquet"
    write_download(output, CITY, bbox=None)
    assert check(output) is True


def test_needs_download_never_writes_the_state(tmp_path):
    output = tmp_path / "sf_buildings.parquet"
    write_download(output, MISSION)
    state = Path(f"{output}.state")
    before = state.read_bytes()
    check(output)
    assert state.read_bytes() == before
    missing = tmp_path / "other.parquet"
    check(missing)
    assert not Path(f"{missing}.state").exists()


# ---- main -----------------------------------------------------------------------------------

def test_dry_run_prints_the_three_commands_and_runs_nothing(tmp_path, capsys):
    code, runner = run_main(tmp_path, "--dry-run")
    assert code == 0
    assert runner.calls == []
    lines = capsys.readouterr().out.splitlines()
    assert len(lines) == 3
    expected = build_commands(CITY, RELEASE, tmp_path / "data")
    for line, command in zip(lines, expected):
        assert line.split() == command
    assert not (tmp_path / "data").exists()


def test_without_dry_run_the_runner_gets_the_three_commands_when_nothing_is_downloaded(tmp_path):
    code, runner = run_main(tmp_path)
    assert code == 0
    assert runner.calls == build_commands(CITY, RELEASE, tmp_path / "data")


def test_up_to_date_themes_are_skipped_and_the_others_run(tmp_path, capsys):
    data = tmp_path / "data"
    write_download(data / "sf_buildings.parquet", CITY, type_="building")
    write_download(data / "sf_addresses.parquet", CITY, type_="address", release="2026-10-21.0")
    code, runner = run_main(tmp_path)
    assert code == 0
    assert runner.themes() == ["places", "addresses"]
    err = capsys.readouterr().err
    assert "buildings" in err and "up to date" in err


def test_dry_run_lists_only_the_downloads_that_are_needed(tmp_path, capsys):
    write_download(tmp_path / "data" / "sf_buildings.parquet", CITY, type_="building")
    code, runner = run_main(tmp_path, "--dry-run")
    assert code == 0 and runner.calls == []
    lines = capsys.readouterr().out.splitlines()
    assert [line.split()[-1] for line in lines] == [
        str(tmp_path / "data" / "sf_places.parquet"),
        str(tmp_path / "data" / "sf_addresses.parquet")]


def test_force_downloads_every_theme_even_when_up_to_date(tmp_path):
    data = tmp_path / "data"
    for theme, theme_type in THEMES.items():
        write_download(data / f"sf_{theme}.parquet", CITY, type_=theme_type)
    assert run_main(tmp_path)[1].calls == []
    code, runner = run_main(tmp_path, "--force")
    assert code == 0
    assert runner.themes() == ["buildings", "places", "addresses"]


def test_themes_option_limits_the_downloads(tmp_path):
    code, runner = run_main(tmp_path, "--themes", "places,addresses")
    assert code == 0
    assert runner.themes() == ["places", "addresses"]


def test_an_unknown_theme_in_the_option_is_a_usage_error(tmp_path, capsys):
    with pytest.raises(SystemExit) as exit_info:
        run_main(tmp_path, "--themes", "buildings,roads")
    assert exit_info.value.code != 0
    assert "roads" in capsys.readouterr().err


def test_the_data_directory_is_created_before_a_download(tmp_path):
    run_main(tmp_path)
    assert (tmp_path / "data").is_dir()


def test_the_mission_is_the_default_area(tmp_path):
    runner = FakeRunner()
    code = main(["--release", RELEASE, "--data-dir", str(tmp_path), "--dry-run"], runner=runner)
    assert code == 0 and runner.calls == []


def test_a_failing_download_exits_non_zero_naming_the_theme_and_stops(tmp_path, capsys):
    code, runner = run_main(tmp_path, runner=FakeRunner(fail={"places"}))
    assert code != 0
    assert runner.themes() == ["buildings", "places"]      # addresses is not attempted
    assert "places" in capsys.readouterr().err


def test_a_missing_overturemaps_command_exits_non_zero_with_a_message(tmp_path, capsys):
    code, runner = run_main(tmp_path, runner=FakeRunner(missing=True))
    assert code != 0
    assert "overturemaps" in capsys.readouterr().err


def test_the_default_runner_is_subprocess_run():
    assert inspect.signature(main).parameters["runner"].default is subprocess.run


def test_requirements_pin_duckdb_and_the_overturemaps_client_exactly():
    """`pip install -r requirements.txt` must give a clean checkout every package the Makefile runs."""
    lines = [line.split("#")[0].strip()
             for line in (REPO_ROOT / "requirements.txt").read_text(encoding="utf-8").splitlines()]
    pins = {}
    for line in filter(None, lines):
        name, equals, version = line.partition("==")
        assert equals == "==" and version and not any(c in version for c in "<>=~!,;"), (
            f"{line!r} is not an exact pin")
        pins[name.strip().lower()] = version
    assert {"duckdb", "overturemaps"} <= set(pins)


def test_requirements_pin_pytest_because_make_test_needs_it_after_a_clean_pip_install():
    """The README's rebuild steps end with `make test`; a fresh venv from requirements.txt must be able to run it."""
    lines = [line.split("#")[0].strip()
             for line in (REPO_ROOT / "requirements.txt").read_text(encoding="utf-8").splitlines()]
    names = {line.partition("==")[0].strip().lower() for line in lines if line}
    assert "pytest" in names
