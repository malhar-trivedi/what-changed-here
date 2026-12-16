"""The `tiles` and `publish` targets of the Makefile, run against throwaway directories.

Never against build/ or web/public/data: BUNDLE_DIR and PUBLISH_DIR point into tmp_path.
"""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parent.parent
PUBLISHED = ["meta.json", "neighborhoods.json", "search.json", "buildings.pmtiles"]

pytestmark = pytest.mark.skipif(shutil.which("make") is None, reason="make is not installed")
needs_tippecanoe = pytest.mark.skipif(
    shutil.which("tippecanoe") is None, reason="tippecanoe is not installed")


def make(target, **variables):
    args = ["make", "-C", str(REPO), target] + [f"{k}={v}" for k, v in variables.items()]
    return subprocess.run(args, capture_output=True, text=True)


def fake_bundle(directory):
    """A directory shaped like build/bundle after `make bundle tiles`."""
    (directory / "timelines").mkdir(parents=True)
    for name in PUBLISHED + ["bridge.csv", "buildings.geojsonl"]:
        (directory / name).write_text(f"new {name}", encoding="utf-8")
    (directory / "timelines" / "mission.json").write_text("{}", encoding="utf-8")
    (directory / "timelines" / "castro-upper-market.json").write_text("{}", encoding="utf-8")


def tree(directory):
    return {path.relative_to(directory).as_posix(): path.read_text(encoding="utf-8")
            for path in sorted(directory.rglob("*")) if path.is_file()}


# ---- publish ----------------------------------------------------------------------------------

def test_publish_copies_the_served_files_and_the_timelines_into_publish_dir(tmp_path):
    bundle, target = tmp_path / "bundle", tmp_path / "public"
    fake_bundle(bundle)
    run = make("publish", BUNDLE_DIR=bundle, PUBLISH_DIR=target)
    assert run.returncode == 0, run.stderr
    assert tree(target) == {
        **{name: f"new {name}" for name in PUBLISHED},
        "timelines/mission.json": "{}", "timelines/castro-upper-market.json": "{}",
    }


def test_publish_deletes_the_old_files_there_first(tmp_path):
    bundle, target = tmp_path / "bundle", tmp_path / "public"
    fake_bundle(bundle)
    (target / "timelines").mkdir(parents=True)
    for stale in ("buildings.geojson", "timelines.json", "meta.json", "timelines/noe-valley.json"):
        (target / stale).write_text("old", encoding="utf-8")
    (target / "bridge.csv").write_text("not ours to delete", encoding="utf-8")
    run = make("publish", BUNDLE_DIR=bundle, PUBLISH_DIR=target)
    assert run.returncode == 0, run.stderr
    files = tree(target)
    assert not {"buildings.geojson", "timelines.json", "timelines/noe-valley.json"} & set(files)
    assert files["meta.json"] == "new meta.json"
    assert files["bridge.csv"] == "not ours to delete"
    assert sorted(f for f in files if f.startswith("timelines/")) == [
        "timelines/castro-upper-market.json", "timelines/mission.json"]


@pytest.mark.parametrize("missing", PUBLISHED + ["timelines"])
def test_publish_fails_with_a_message_and_changes_nothing_when_the_bundle_is_incomplete(
        tmp_path, missing):
    bundle, target = tmp_path / "bundle", tmp_path / "public"
    fake_bundle(bundle)
    target.mkdir()
    (target / "meta.json").write_text("old", encoding="utf-8")
    victim = bundle / missing
    shutil.rmtree(victim) if victim.is_dir() else victim.unlink()
    run = make("publish", BUNDLE_DIR=bundle, PUBLISH_DIR=target)
    assert run.returncode != 0
    assert missing in run.stderr and "make bundle tiles" in run.stderr
    assert tree(target) == {"meta.json": "old"}


def test_publish_fails_when_there_is_no_bundle_at_all(tmp_path):
    run = make("publish", BUNDLE_DIR=tmp_path / "nothing", PUBLISH_DIR=tmp_path / "public")
    assert run.returncode != 0 and "make bundle tiles" in run.stderr
    assert not (tmp_path / "public").exists()


# ---- tiles ------------------------------------------------------------------------------------

def test_tiles_fails_with_a_message_when_tippecanoe_is_missing(tmp_path):
    bundle = tmp_path / "bundle"
    bundle.mkdir()
    (bundle / "buildings.geojsonl").write_text("", encoding="utf-8")
    run = make("tiles", BUNDLE_DIR=bundle, TIPPECANOE="no-such-tippecanoe")
    assert run.returncode != 0
    assert "no-such-tippecanoe" in run.stderr and "tippecanoe" in run.stderr
    assert not (bundle / "buildings.pmtiles").exists()


@needs_tippecanoe
def test_tiles_fails_with_a_message_when_the_bundle_is_missing(tmp_path):
    run = make("tiles", BUNDLE_DIR=tmp_path / "nothing")
    assert run.returncode != 0
    assert "buildings.geojsonl" in run.stderr and "make bundle" in run.stderr


@needs_tippecanoe
def test_tiles_builds_a_pmtiles_archive_with_the_buildings_layer(tmp_path):
    feature = {"type": "Feature",
               "properties": {"id": "b1", "n": 1, "nb": "mission", "cx": -122.4199, "cy": 37.7601},
               "geometry": {"type": "Polygon", "coordinates": [[
                   [-122.42, 37.76], [-122.4198, 37.76], [-122.4198, 37.7602],
                   [-122.42, 37.7602], [-122.42, 37.76]]]}}
    bundle = tmp_path / "bundle"
    bundle.mkdir()
    (bundle / "buildings.geojsonl").write_text(json.dumps(feature) + "\n", encoding="utf-8")
    run = make("tiles", BUNDLE_DIR=bundle)
    assert run.returncode == 0, run.stderr
    header = (bundle / "buildings.pmtiles").read_bytes()[:127]
    assert header[:7] == b"PMTiles"
    assert (header[100], header[101]) == (11, 16)            # min and max zoom of the PMTiles v3 header
