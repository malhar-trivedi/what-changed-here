"""The rows of places.json, the Overture places as dots on the map (docs/bundle-contract.md).

    GROUP_LABELS            the five group names, in group-id order (meta.json "places" groups)
    MIN_CONFIDENCE          a place needs at least this confidence (0.6) to be kept
    group_of(hierarchy_first, primary)
                            the group id of a place, from the first level of its taxonomy hierarchy
                            and its primary category
    category_label(primary) "indian_restaurant" -> "Indian Restaurant"; None without a category
    place_rows(places_parquet)
                            the selected rows [lon, lat, group, name, category, address, phone,
                            website], sorted as the contract says

A place is kept when operating_status is 'open', confidence is at least MIN_CONFIDENCE and
names.primary is not blank. The rows depend only on the parquet file, never on the order of its
rows, so repeated runs give identical bytes once bundle.py writes them.
"""
from pathlib import Path

import duckdb

GROUP_LABELS = ("Food & Drink", "Shopping", "Arts & Sights", "Parks & Recreation",
                "Everything else")
MIN_CONFIDENCE = 0.6

EVERYTHING_ELSE = 4
# The first level of taxonomy.hierarchy that has a group of its own.
HIERARCHY_GROUPS = {
    "food_and_drink": 0,
    "shopping": 1,
    "arts_and_entertainment": 2,
    "sports_and_recreation": 3,
}
CULTURAL_AND_HISTORIC = "cultural_and_historic"
ARTS_AND_SIGHTS = 2
# Within cultural_and_historic, these are not sights: they go to Everything else. A primary that
# ends with _place_of_worship, or is exactly place_of_worship or religious_organization.
WORSHIP_SUFFIX = "_place_of_worship"
NOT_SIGHTS = ("place_of_worship", "religious_organization")

# One row per place of the file that passes the three rules, apart from the blank name, which
# is judged in Python with the same strip() as the trimming.
SELECT_PLACES = """
    SELECT id, ST_X(geometry), ST_Y(geometry), names."primary", taxonomy."primary",
           taxonomy.hierarchy[1], addresses[1].freeform, addresses[1].locality, phones[1],
           websites[1]
    FROM read_parquet(?)
    WHERE operating_status = 'open' AND confidence >= ?
"""


def group_of(hierarchy_first, primary):
    """The group id (0 to 4, an index into GROUP_LABELS) of a place.

    `hierarchy_first` is taxonomy.hierarchy[1] (None when the place has no hierarchy) and
    `primary` is taxonomy.primary. cultural_and_historic is Arts & Sights unless the primary
    category ends with _place_of_worship or is place_of_worship or religious_organization, which
    is Everything else.
    """
    if hierarchy_first == CULTURAL_AND_HISTORIC:
        worship = primary is not None and (
            primary.endswith(WORSHIP_SUFFIX) or primary in NOT_SIGHTS)
        return EVERYTHING_ELSE if worship else ARTS_AND_SIGHTS
    return HIERARCHY_GROUPS.get(hierarchy_first, EVERYTHING_ELSE)


def category_label(primary):
    """Each `_` of taxonomy.primary becomes a space and each word is capitalized; None for none."""
    if primary is None or not primary.strip():
        return None
    return " ".join(word[:1].upper() + word[1:] for word in primary.strip().split("_"))


def blank_to_none(text):
    """`text` trimmed, or None when nothing is left (or it is None)."""
    text = None if text is None else text.strip()
    return text or None


def address_of(freeform, locality):
    """The freeform text, then ", " and the locality when there is one; None without freeform."""
    freeform = blank_to_none(freeform)
    if freeform is None:
        return None
    locality = blank_to_none(locality)
    return freeform if locality is None else f"{freeform}, {locality}"


def place_rows(places_parquet):
    """The sorted rows of places.json for an Overture places parquet file.

    A row is [lon, lat, group, name, category, address, phone, website]; the coordinates have
    6 decimals. Rows are sorted by group, name ignoring case, lon, lat, then the Overture id.
    FileNotFoundError when the file is missing; ValueError naming a kept place without a point.
    """
    places_parquet = Path(places_parquet)
    if not places_parquet.exists():
        raise FileNotFoundError(f"places file {places_parquet} not found")
    con = duckdb.connect()
    try:
        con.execute("LOAD spatial")
        fetched = con.execute(SELECT_PLACES, [str(places_parquet), MIN_CONFIDENCE]).fetchall()
    finally:
        con.close()

    keyed = []
    for (place_id, lon, lat, name, primary, hierarchy_first, freeform, locality, phone,
         website) in fetched:
        name = blank_to_none(name)
        if name is None:
            continue
        if lon is None or lat is None:
            raise ValueError(f"place {place_id} ({name!r}) has no point")
        lon, lat = round(lon, 6), round(lat, 6)
        group = group_of(hierarchy_first, primary)
        row = [lon, lat, group, name, category_label(primary), address_of(freeform, locality),
               phone, blank_to_none(website)]
        keyed.append(((group, name.lower(), lon, lat, place_id), row))
    keyed.sort(key=lambda pair: pair[0])
    return [row for _, row in keyed]
