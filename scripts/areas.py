"""The areas the pipeline can build.

An area is a name, the prefix of its input files in data/ and the bounding box that scopes the
registry rows and the Overture download. The Mission is the small dev and test area; the city is
the whole of San Francisco. The input files of an area are data/<prefix>_buildings.parquet,
data/<prefix>_places.parquet and data/<prefix>_addresses.parquet.

    python scripts/areas.py san-francisco     prints the file prefix (sf), for the Makefile
"""
import sys
from dataclasses import dataclass
from pathlib import Path

DEFAULT_AREA = "mission"


@dataclass(frozen=True)
class Area:
    name: str
    prefix: str
    bbox: tuple[float, float, float, float]  # west, south, east, north

    def data_file(self, data_dir, theme):
        """The parquet file of a theme (buildings, places or addresses) in `data_dir`."""
        return Path(data_dir) / f"{self.prefix}_{theme}.parquet"


AREAS = {
    area.name: area
    for area in (
        Area("mission", "mission", (-122.428, 37.747, -122.403, 37.770)),
        Area("san-francisco", "sf", (-122.5200, 37.7000, -122.3500, 37.8350)),
    )
}


def get_area(name):
    """The area called `name`; ValueError listing the known names when there is none."""
    try:
        return AREAS[name]
    except KeyError:
        raise ValueError(f"unknown area {name!r}; known areas: {', '.join(AREAS)}") from None


def main(argv=None):
    args = sys.argv[1:] if argv is None else argv
    if len(args) != 1:
        print("usage: areas.py AREA", file=sys.stderr)
        return 2
    try:
        print(get_area(args[0]).prefix)
    except ValueError as error:
        print(error, file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
