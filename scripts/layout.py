"""Pure helpers for the whole-city bundle layout (docs/bundle-contract.md, "Layout (M4)").

scripts/bundle.py does the file work; the rules live here so that they can be tested alone.

    slugify(name)                      neighborhood name -> file and URL slug
    slug_table(names)                  {name: slug}; ValueError when two names share a slug
    building_neighborhood(names)       the neighborhood of a building, from its tenants' names
    geometry_bbox(geometry)            [west, south, east, north] of a GeoJSON geometry
    merge_bboxes(bboxes)               the bounding box of several bounding boxes
    bbox_center(bbox)                  (cx, cy), the center of a bounding box, 6 decimals
    tile_feature(properties, geometry, nb, cx, cy)
                                       the GeoJSON feature of a building, as tippecanoe reads it
    search_label(addresses)            the display address of a building, None without one
    search_rows(buildings)             the rows of search.json
    neighborhood_summaries(records, first_year, last_year)
                                       the entries of neighborhoods.json

A building passed to `search_rows` is {"id", "nb", "cx", "cy", "addresses"} (the addresses of its
tenants in timeline order). A record passed to `neighborhood_summaries` is {"slug", "name", "bbox",
"tenants"} for one building: tenants are dicts with start, end, status and storefront.
"""
import re
from collections import Counter

CLOSED_UNKNOWN = "closed_unknown"
# `#` or one of these as a whole word: the address names a unit inside the building. The same
# rule as the storefront signal of sql/03_tenants.sql and as buildingAddress in web/src/lib.
UNIT_MARKER = re.compile(r"#|\b(?:apt|unit|ste|suite|fl|floor|rm|room)\b", re.IGNORECASE)


def slugify(name):
    """Lower case, each run of characters other than ASCII letters and digits becomes one `-`,
    none at either end: "Financial District/South Beach" is "financial-district-south-beach".

    ValueError for a name with no letter or digit at all (its slug would be empty).
    """
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    if not slug:
        raise ValueError(f"neighborhood name {name!r} has no letter or digit to make a slug from")
    return slug


def slug_table(names):
    """{name: slug} for the distinct `names`. ValueError naming both when two names collide."""
    table, owner = {}, {}
    for name in sorted(set(names)):
        slug = slugify(name)
        if slug in owner:
            raise ValueError(
                f"neighborhood names {owner[slug]!r} and {name!r} have the same slug {slug!r}")
        owner[slug] = name
        table[name] = slug
    return table


def building_neighborhood(names):
    """The neighborhood name held by most of a building's tenants; a tie goes to the name that
    sorts first. Names are trimmed and blank ones do not vote; ValueError when none is left."""
    votes = Counter(name.strip() for name in names if name and name.strip())
    if not votes:
        raise ValueError("no tenant has a neighborhood name")
    return min(votes, key=lambda name: (-votes[name], name))


def _points(coordinates):
    """Every [lon, lat] position of a GeoJSON coordinates array of any nesting depth."""
    if coordinates and isinstance(coordinates[0], (int, float)):
        yield coordinates
    else:
        for part in coordinates:
            yield from _points(part)


def geometry_bbox(geometry):
    """[west, south, east, north] of a Polygon or MultiPolygon."""
    points = list(_points(geometry["coordinates"]))
    lons, lats = [p[0] for p in points], [p[1] for p in points]
    return [min(lons), min(lats), max(lons), max(lats)]


def merge_bboxes(bboxes):
    """The bounding box of several [west, south, east, north] boxes."""
    bboxes = list(bboxes)
    return [min(b[0] for b in bboxes), min(b[1] for b in bboxes),
            max(b[2] for b in bboxes), max(b[3] for b in bboxes)]


def bbox_center(bbox):
    """(longitude, latitude) of the center of a bounding box, rounded to 6 decimals."""
    west, south, east, north = bbox
    return round((west + east) / 2, 6), round((south + north) / 2, 6)


def tile_feature(properties, geometry, nb, cx, cy):
    """The feature written to buildings.geojsonl: `properties` followed by nb, cx and cy."""
    return {"type": "Feature", "properties": {**properties, "nb": nb, "cx": cx, "cy": cy},
            "geometry": geometry}


def search_label(addresses):
    """The display address of a building, from its tenants' addresses in timeline order.

    Among the non-blank (trimmed) addresses the shortest one without a unit marker, or the
    shortest of all when every one has a marker; of equal length the first wins. None when no
    address is usable.
    """
    usable = [address.strip() for address in addresses if address and address.strip()]

    def shortest(candidates):
        return min(candidates, key=len, default=None)       # min keeps the first of equals

    return shortest([a for a in usable if not UNIT_MARKER.search(a)]) or shortest(usable)


def search_rows(buildings):
    """[label, id, nb, cx, cy] for every building with a usable address, sorted by label
    (ignoring case) and then id."""
    rows = []
    for building in buildings:
        label = search_label(building["addresses"])
        if label is not None:
            rows.append([label, building["id"], building["nb"], building["cx"], building["cy"]])
    rows.sort(key=lambda row: (row[0].lower(), row[1]))
    return rows


def _year_counts(tenants, first_year, last_year):
    """{year: [arrivals, departures, storefront arrivals, storefront departures]} over tenants.

    Administratively closed rows (closed_unknown) count for neither: their dates are not events.
    """
    counts = {year: [0, 0, 0, 0] for year in range(first_year, last_year + 1)}
    for tenant in tenants:
        if tenant["status"] == CLOSED_UNKNOWN:
            continue
        for slot, year in ((0, tenant["start"]), (1, tenant["end"])):
            if year in counts:
                counts[year][slot] += 1
                if tenant["storefront"]:
                    counts[year][slot + 2] += 1
    return counts


def neighborhood_summaries(records, first_year, last_year):
    """The entries of neighborhoods.json: one per slug among the building `records`, sorted by name.

    A neighborhood's tenants are the tenants of its buildings and its bbox bounds its buildings.
    """
    by_slug = {}
    for record in records:
        by_slug.setdefault(record["slug"], []).append(record)
    summaries = []
    for slug, group in by_slug.items():
        tenants = [tenant for record in group for tenant in record["tenants"]]
        counts = _year_counts(tenants, first_year, last_year)
        summaries.append({
            "slug": slug,
            "name": group[0]["name"],
            "bbox": merge_bboxes(record["bbox"] for record in group),
            "buildings": len(group),
            "tenants": len(tenants),
            "years": [
                {"year": year, "arrivals": a, "departures": d, "storefront_arrivals": sa,
                 "storefront_departures": sd}
                for year, (a, d, sa, sd) in counts.items()
            ],
        })
    summaries.sort(key=lambda summary: summary["name"])
    return summaries
