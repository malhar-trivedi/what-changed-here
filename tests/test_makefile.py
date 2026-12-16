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
needs_tippecanoe_decode = pytest.mark.skipif(
    shutil.which("tippecanoe") is None or shutil.which("tippecanoe-decode") is None,
    reason="tippecanoe and tippecanoe-decode are not installed")


def make(target, *options, **variables):
    args = ["make", "-C", str(REPO), target, *options] + [f"{k}={v}" for k, v in variables.items()]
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


def test_the_tiles_recipe_has_the_zooms_and_every_flag_of_the_bundle_contract(tmp_path):
    """`make -n` prints the recipe without running it, so this needs no tippecanoe."""
    run = make("tiles", "-n", BUNDLE_DIR=tmp_path)
    assert run.returncode == 0, run.stderr
    [command] = [line for line in run.stdout.splitlines() if line.startswith("tippecanoe ")]
    assert command == (
        f"tippecanoe -o {tmp_path}/buildings.pmtiles -l buildings -Z11 -z16 --no-feature-limit "
        f"--no-tile-size-limit --no-tiny-polygon-reduction --force -q {tmp_path}/buildings.geojsonl")


def tiny_and_big_buildings():
    """GeoJSON features of 30 squares 2.5 m wide, about 9 m apart, and one 20 m building.

    A 2.5 m footprint is smaller than a tile unit at zoom 11 and 12. Unless told not to
    (--no-tiny-polygon-reduction) tippecanoe merges such polygons away: 4 of the 30 squares are
    left at zoom 11 and 18 at zoom 12.
    """
    def square(building_id, lon, lat, size):
        ring = [[lon, lat], [lon + size, lat], [lon + size, lat + size], [lon, lat + size],
                [lon, lat]]
        return {"type": "Feature", "properties": {"id": building_id},
                "geometry": {"type": "Polygon", "coordinates": [ring]}}

    tiny = [square(f"tiny{i:02d}", -122.42 + (i % 6) * 0.0001, 37.76 + (i // 6) * 0.0001, 0.00003)
            for i in range(30)]
    return tiny + [square("big", -122.41, 37.77, 0.0002)]


def ids_by_zoom(pmtiles):
    """{zoom: set of the `id` property of the features in that zoom's tiles}, by tippecanoe-decode."""
    decoded = subprocess.run(["tippecanoe-decode", str(pmtiles)], capture_output=True, text=True,
                             check=True).stdout
    by_zoom = {}
    for tile in json.loads(decoded)["features"]:
        zoom = tile["properties"]["zoom"]
        for layer in tile["features"]:
            by_zoom.setdefault(zoom, set()).update(f["properties"]["id"] for f in layer["features"])
    return by_zoom


@needs_tippecanoe_decode
def test_tiles_keep_every_building_at_every_zoom_even_the_tiny_ones(tmp_path):
    features = tiny_and_big_buildings()
    (tmp_path / "buildings.geojsonl").write_text(
        "".join(json.dumps(feature) + "\n" for feature in features), encoding="utf-8")
    run = make("tiles", BUNDLE_DIR=tmp_path)
    assert run.returncode == 0, run.stderr
    everything = {feature["properties"]["id"] for feature in features}
    by_zoom = ids_by_zoom(tmp_path / "buildings.pmtiles")
    assert sorted(by_zoom) == [11, 12, 13, 14, 15, 16]
    assert {zoom: len(ids) for zoom, ids in by_zoom.items()} == {z: 31 for z in range(11, 17)}
    assert all(ids == everything for ids in by_zoom.values())
