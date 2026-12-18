"""The `tiles` and `publish` targets of the Makefile, run against throwaway directories.

Never against build/ or web/public/data: BUNDLE_DIR and PUBLISH_DIR point into tmp_path.
"""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parent.parent
PUBLISHED = ["meta.json", "neighborhoods.json", "search.json", "places.json", "buildings.pmtiles"]

pytestmark = pytest.mark.skipif(shutil.which("make") is None, reason="make is not installed")
needs_tippecanoe = pytest.mark.skipif(
    shutil.which("tippecanoe") is None, reason="tippecanoe is not installed")
needs_tippecanoe_decode = pytest.mark.skipif(
    shutil.which("tippecanoe") is None or shutil.which("tippecanoe-decode") is None,
    reason="tippecanoe and tippecanoe-decode are not installed")


def make(target, *options, **variables):
    args = ["make", "-C", str(REPO), target, *options] + [f"{k}={v}" for k, v in variables.items()]
    return subprocess.run(args, capture_output=True, text=True)


def fake_bundle(directory, area=None):
    """A directory shaped like build/bundle after `make bundle tiles`.

    Every file holds "new <name>"; with `area`, meta.json is instead a JSON object with that area.
    """
    (directory / "timelines").mkdir(parents=True)
    for name in PUBLISHED + ["bridge.csv", "buildings.geojsonl"]:
        (directory / name).write_text(f"new {name}", encoding="utf-8")
    if area is not None:
        (directory / "meta.json").write_text(json.dumps({"area": area}), encoding="utf-8")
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


def test_publish_copies_places_json(tmp_path):
    bundle, target = tmp_path / "bundle", tmp_path / "public"
    fake_bundle(bundle)
    run = make("publish", BUNDLE_DIR=bundle, PUBLISH_DIR=target)
    assert run.returncode == 0, run.stderr
    assert (target / "places.json").read_text(encoding="utf-8") == "new places.json"


def test_publish_deletes_an_old_places_json_before_copying_the_new_one(tmp_path):
    bundle, target = tmp_path / "bundle", tmp_path / "public"
    fake_bundle(bundle)
    target.mkdir()
    (target / "places.json").write_text("old", encoding="utf-8")
    run = make("publish", BUNDLE_DIR=bundle, PUBLISH_DIR=target)
    assert run.returncode == 0, run.stderr
    assert (target / "places.json").read_text(encoding="utf-8") == "new places.json"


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


# ---- publish: the area guard ------------------------------------------------------------------

def published_area_dir(directory, meta):
    """A PUBLISH_DIR that already holds data, with `meta` (a dict, or raw text) as its meta.json."""
    directory.mkdir(parents=True)
    (directory / "timelines").mkdir()
    (directory / "timelines" / "old-hood.json").write_text("{}", encoding="utf-8")
    (directory / "search.json").write_text("old search", encoding="utf-8")
    (directory / "meta.json").write_text(
        meta if isinstance(meta, str) else json.dumps(meta), encoding="utf-8")
    return directory


def test_publish_to_the_same_area_goes_ahead_and_says_which_area_it_publishes(tmp_path):
    bundle, target = tmp_path / "bundle", tmp_path / "public"
    fake_bundle(bundle, area="san-francisco")
    published_area_dir(target, {"area": "san-francisco"})
    run = make("publish", BUNDLE_DIR=bundle, PUBLISH_DIR=target)
    assert run.returncode == 0, run.stderr
    assert json.loads((target / "meta.json").read_text(encoding="utf-8")) == {"area": "san-francisco"}
    assert "san-francisco" in run.stdout and str(target) in run.stdout
    assert not (target / "timelines" / "old-hood.json").exists()


def test_publish_of_another_area_refuses_names_both_and_leaves_the_target_untouched(tmp_path):
    bundle, target = tmp_path / "bundle", tmp_path / "public"
    fake_bundle(bundle, area="mission")
    published_area_dir(target, {"area": "san-francisco"})
    before = tree(target)
    run = make("publish", BUNDLE_DIR=bundle, PUBLISH_DIR=target)
    assert run.returncode != 0
    assert "san-francisco" in run.stderr and "mission" in run.stderr
    assert "ALLOW_AREA_CHANGE=1" in run.stderr
    assert tree(target) == before


def test_publish_of_another_area_goes_ahead_with_allow_area_change(tmp_path):
    bundle, target = tmp_path / "bundle", tmp_path / "public"
    fake_bundle(bundle, area="mission")
    published_area_dir(target, {"area": "san-francisco"})
    run = make("publish", BUNDLE_DIR=bundle, PUBLISH_DIR=target, ALLOW_AREA_CHANGE=1)
    assert run.returncode == 0, run.stderr
    assert json.loads((target / "meta.json").read_text(encoding="utf-8")) == {"area": "mission"}
    assert "mission" in run.stdout
    assert not (target / "timelines" / "old-hood.json").exists()


@pytest.mark.parametrize("old_meta", [
    pytest.param({"building_count": 5385, "first_year": 2014}, id="no-area-field-the-old-layout"),
    pytest.param("not json", id="unreadable"),
    pytest.param(None, id="no-meta-json"),
])
def test_publish_goes_ahead_when_the_target_names_no_area(tmp_path, old_meta):
    bundle, target = tmp_path / "bundle", tmp_path / "public"
    fake_bundle(bundle, area="san-francisco")
    if old_meta is None:
        target.mkdir()
        (target / "search.json").write_text("old search", encoding="utf-8")
    else:
        published_area_dir(target, old_meta)
    run = make("publish", BUNDLE_DIR=bundle, PUBLISH_DIR=target)
    assert run.returncode == 0, run.stderr
    assert json.loads((target / "meta.json").read_text(encoding="utf-8")) == {"area": "san-francisco"}


def test_publish_goes_ahead_when_the_target_does_not_exist_yet(tmp_path):
    bundle, target = tmp_path / "bundle", tmp_path / "not" / "there" / "yet"
    fake_bundle(bundle, area="san-francisco")
    run = make("publish", BUNDLE_DIR=bundle, PUBLISH_DIR=target)
    assert run.returncode == 0, run.stderr
    assert json.loads((target / "meta.json").read_text(encoding="utf-8")) == {"area": "san-francisco"}


# ---- publish: quoting and parallel make -------------------------------------------------------

def make_in(work, target, **variables):
    """Runs the Makefile of the repository with `work` as the working directory, so that a recipe that splits a
    path at a space can only reach into `work`, never into the repository."""
    work.mkdir(exist_ok=True)
    args = ["make", "-f", str(REPO / "Makefile"), target] + [f"{k}={v}" for k, v in variables.items()]
    return subprocess.run(args, capture_output=True, text=True, cwd=work)


def space_fixture(tmp_path):
    """A bundle, a target whose name has a space, and `decoy`: the directory that name starts with."""
    decoy = tmp_path / "decoy"
    decoy.mkdir()
    (decoy / "keep.txt").write_text("not ours to delete", encoding="utf-8")
    target = tmp_path / "decoy zz-public"
    (target / "timelines").mkdir(parents=True)
    (target / "timelines" / "old-hood.json").write_text("old", encoding="utf-8")
    (target / "buildings.geojson").write_text("old", encoding="utf-8")
    return decoy, target


EXPECTED_AFTER_PUBLISH = {
    **{name: f"new {name}" for name in PUBLISHED},
    "timelines/mission.json": "{}", "timelines/castro-upper-market.json": "{}",
}


def test_publish_into_a_directory_with_a_space_in_its_name_deletes_nothing_else(tmp_path):
    """An unquoted `rm -rf $(PUBLISH_DIR)/timelines` would delete the first word of the name: `decoy`."""
    bundle = tmp_path / "bundle"
    fake_bundle(bundle)
    decoy, target = space_fixture(tmp_path)
    run = make_in(tmp_path / "work", "publish", BUNDLE_DIR=bundle, PUBLISH_DIR=target)
    assert run.returncode == 0, run.stderr
    assert tree(target) == EXPECTED_AFTER_PUBLISH
    assert tree(decoy) == {"keep.txt": "not ours to delete"}
    assert sorted(path.name for path in (tmp_path / "work").iterdir()) == []


def test_publish_from_a_bundle_directory_with_a_space_in_its_name(tmp_path):
    bundle = tmp_path / "the bundle"
    fake_bundle(bundle, area="san-francisco")
    target = tmp_path / "public"
    run = make_in(tmp_path / "work", "publish", BUNDLE_DIR=bundle, PUBLISH_DIR=target)
    assert run.returncode == 0, run.stderr
    assert json.loads((target / "meta.json").read_text(encoding="utf-8")) == {"area": "san-francisco"}
    assert sorted(path.name for path in (target / "timelines").iterdir()) == [
        "castro-upper-market.json", "mission.json"]


def test_the_area_guard_works_in_directories_with_a_space_too(tmp_path):
    bundle = tmp_path / "the bundle"
    fake_bundle(bundle, area="mission")
    target = published_area_dir(tmp_path / "public data", {"area": "san-francisco"})
    before = tree(target)
    run = make_in(tmp_path / "work", "publish", BUNDLE_DIR=bundle, PUBLISH_DIR=target)
    assert run.returncode != 0 and "ALLOW_AREA_CHANGE=1" in run.stderr
    assert tree(target) == before


def test_the_makefile_declares_notparallel_so_make_j_cannot_race_bundle_tiles_and_publish():
    """These targets declare no prerequisites, so under -j they would start together."""
    lines = (REPO / "Makefile").read_text(encoding="utf-8").splitlines()
    assert ".NOTPARALLEL:" in lines


def test_the_makefile_header_names_the_two_things_make_does_not_fetch():
    """tippecanoe is a system dependency, and registry.csv is downloaded by hand."""
    header = []
    for line in (REPO / "Makefile").read_text(encoding="utf-8").splitlines():
        if not line.startswith("#"):
            break
        header.append(line)
    text = " ".join(header)
    assert "brew install tippecanoe" in text and "system" in text
    assert "data/registry.csv" in text and "DataSF" in text and "by hand" in text


def test_the_makefile_header_names_places_json_among_the_files_bundle_and_publish_handle():
    header = []
    for line in (REPO / "Makefile").read_text(encoding="utf-8").splitlines():
        if not line.startswith("#"):
            break
        header.append(line)
    assert "places.json" in " ".join(header)


# ---- bundle -----------------------------------------------------------------------------------

@pytest.mark.parametrize("area, prefix", [("mission", "mission"), ("san-francisco", "sf")])
def test_the_bundle_recipe_gives_bundle_py_the_places_file_of_the_area(area, prefix):
    """`make -n` prints the recipe without running it."""
    run = make("bundle", "-n", AREA=area)
    assert run.returncode == 0, run.stderr
    [command] = [line for line in run.stdout.splitlines() if "scripts/bundle.py" in line]
    assert f"--places data/{prefix}_places.parquet" in command
    assert f"--addresses data/{prefix}_addresses.parquet" in command


# ---- web --------------------------------------------------------------------------------------

def test_web_builds_the_app_and_then_serves_it_on_the_default_port():
    """`make -n` prints the recipe without running it, so this builds and serves nothing."""
    run = make("web", "-n")
    assert run.returncode == 0, run.stderr
    assert "npm run build" in run.stdout
    assert "npm run preview -- --port 4173" in run.stdout
    assert run.stdout.index("npm run build") < run.stdout.index("npm run preview")


def test_web_port_can_be_changed():
    run = make("web", "-n", WEB_PORT=5000)
    assert run.returncode == 0, run.stderr
    assert "npm run preview -- --port 5000" in run.stdout
    assert "--port 4173" not in run.stdout


def test_web_says_what_to_do_when_the_web_dependencies_are_not_installed(tmp_path):
    """Run from a copy of the Makefile in an empty directory, where there is no web/node_modules."""
    shutil.copy(REPO / "Makefile", tmp_path / "Makefile")
    run = subprocess.run(["make", "-C", str(tmp_path), "web"], capture_output=True, text=True)
    assert run.returncode != 0
    assert "npm ci" in run.stderr
    assert not (tmp_path / "web").exists()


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
