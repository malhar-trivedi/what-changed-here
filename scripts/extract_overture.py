"""Download the Overture buildings, places and addresses of an area into data/.

For each theme this runs, with the `overturemaps` client from requirements:

    overturemaps download --bbox=W,S,E,N -f geoparquet -t building|place|address \\
        -r RELEASE -o data/<prefix>_buildings|places|addresses.parquet

    python scripts/extract_overture.py --area san-francisco --release 2026-11-18.0 [--dry-run]

The client writes <output>.state next to each file, holding the release, theme type and bounding
box it downloaded. A theme whose file and state already match the area and release is skipped;
--force downloads everything again, --dry-run prints the commands and runs nothing. This script
only reads the state files.
"""
import argparse
import json
import shlex
import subprocess
import sys
from pathlib import Path

from areas import AREAS, DEFAULT_AREA, get_area

REPO_ROOT = Path(__file__).resolve().parent.parent
# theme (the file name part) -> Overture type (the -t option, and `type` in the state file)
THEME_TYPES = {"buildings": "building", "places": "place", "addresses": "address"}


def build_commands(area, release, data_dir, themes=tuple(THEME_TYPES)):
    """The `overturemaps download` command, as an argument list, of each theme in `themes`."""
    west, south, east, north = area.bbox
    bbox = f"--bbox={west},{south},{east},{north}"
    commands = []
    for theme in themes:
        if theme not in THEME_TYPES:
            raise ValueError(f"unknown theme {theme!r}; known themes: {', '.join(THEME_TYPES)}")
        commands.append([
            "overturemaps", "download", bbox, "-f", "geoparquet", "-t", THEME_TYPES[theme],
            "-r", release, "-o", str(area.data_file(data_dir, theme)),
        ])
    return commands


def needs_download(state_path, area, release, theme, output):
    """False only when `output` exists and the state file at `state_path` records the same
    release, theme type and bounding box; true when the state is missing or unreadable too."""
    if not Path(output).exists():
        return True
    try:
        state = json.loads(Path(state_path).read_text(encoding="utf-8"))
        bbox = state["bbox"]
        recorded = (bbox["xmin"], bbox["ymin"], bbox["xmax"], bbox["ymax"])
        return (state["last_release"], state["type"], recorded) != (
            release, THEME_TYPES[theme], area.bbox)
    except (OSError, ValueError, KeyError, TypeError):
        return True


def main(argv=None, runner=subprocess.run):
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--area", choices=list(AREAS), default=DEFAULT_AREA)
    parser.add_argument("--release", required=True, help="Overture release, e.g. 2026-11-18.0")
    parser.add_argument("--data-dir", type=Path, default=REPO_ROOT / "data")
    parser.add_argument("--themes", default=",".join(THEME_TYPES),
                        help="comma-separated, from: " + ", ".join(THEME_TYPES))
    parser.add_argument("--force", action="store_true",
                        help="download even the themes that are up to date")
    parser.add_argument("--dry-run", action="store_true",
                        help="print the commands that would run and run nothing")
    args = parser.parse_args(argv)
    themes = tuple(args.themes.split(","))
    unknown = [theme for theme in themes if theme not in THEME_TYPES]
    if unknown:
        parser.error(f"unknown theme {', '.join(unknown)}; known themes: {', '.join(THEME_TYPES)}")

    area = get_area(args.area)
    pending = []
    for theme, command in zip(themes, build_commands(area, args.release, args.data_dir, themes)):
        output = area.data_file(args.data_dir, theme)
        if args.force or needs_download(Path(f"{output}.state"), area, args.release, theme, output):
            pending.append((theme, command))
        else:
            print(f"{theme}: {output} is up to date for release {args.release}, skipping",
                  file=sys.stderr)

    if not args.dry_run:
        args.data_dir.mkdir(parents=True, exist_ok=True)
    for theme, command in pending:
        print(shlex.join(command), flush=True)
        if args.dry_run:
            continue
        try:
            returncode = runner(command).returncode
        except FileNotFoundError:
            print(f"{theme}: the overturemaps command was not found; run this from the project "
                  "virtualenv (make extract does)", file=sys.stderr)
            return 1
        if returncode != 0:
            print(f"{theme}: overturemaps exited with code {returncode}", file=sys.stderr)
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
