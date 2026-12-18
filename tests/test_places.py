"""scripts/places.py: the group, label and row rules of places.json (docs/bundle-contract.md)."""
import duckdb
import pytest

import places
from helpers import place_row, write_places

FOOD = ("indian_restaurant", ["food_and_drink", "restaurant", "asian_restaurant", "indian_restaurant"])


def rows_of(tmp_path, *place_rows):
    """The rows `place_rows` gives for a parquet file holding `place_rows` (place_row dicts)."""
    tmp_path.mkdir(exist_ok=True)
    path = tmp_path / "places.parquet"
    write_places(path, place_rows)
    return places.place_rows(path)


def named(rows):
    """The names of `rows`, in order."""
    return [row[3] for row in rows]


# ---- the constants -----------------------------------------------------------------------------

def test_the_group_labels_are_the_five_of_the_contract_in_group_id_order():
    assert places.GROUP_LABELS == (
        "Food & Drink", "Shopping", "Arts & Sights", "Parks & Recreation", "Everything else")


def test_the_minimum_confidence_is_0_6():
    assert places.MIN_CONFIDENCE == 0.6


# ---- group_of ----------------------------------------------------------------------------------

@pytest.mark.parametrize("hierarchy_first, primary, group", [
    ("food_and_drink", "indian_restaurant", 0),
    ("shopping", "clothing_store", 1),
    ("arts_and_entertainment", "art_gallery", 2),
    ("cultural_and_historic", "historic_site", 2),
    ("cultural_and_historic", "museum", 2),
    ("cultural_and_historic", None, 2),
    ("sports_and_recreation", "park", 3),
    ("services_and_business", "lawyer", 4),
    ("education", "school", 4),
    ("health_care", None, 4),
])
def test_group_of_maps_the_first_hierarchy_level_to_the_group_of_the_contract(
        hierarchy_first, primary, group):
    assert places.group_of(hierarchy_first, primary) == group


@pytest.mark.parametrize("primary", [
    "christian_place_of_worship", "roman_catholic_place_of_worship", "jewish_place_of_worship",
    "place_of_worship", "religious_organization",
])
def test_places_of_worship_and_religious_organizations_are_everything_else(primary):
    assert places.group_of("cultural_and_historic", primary) == 4


def test_the_worship_rule_applies_to_cultural_and_historic_only():
    assert places.group_of("arts_and_entertainment", "christian_place_of_worship") == 2
    assert places.group_of("arts_and_entertainment", "place_of_worship") == 2
    assert places.group_of("shopping", "religious_organization") == 1


def test_a_missing_hierarchy_is_everything_else():
    assert places.group_of(None, "indian_restaurant") == 4
    assert places.group_of(None, None) == 4


# ---- category_label ----------------------------------------------------------------------------

@pytest.mark.parametrize("primary, label", [
    ("indian_restaurant", "Indian Restaurant"),
    ("cafe", "Cafe"),
    ("historic_site", "Historic Site"),
    ("3d_printing_service", "3d Printing Service"),
])
def test_category_label_turns_underscores_into_spaces_and_capitalizes_each_word(primary, label):
    assert places.category_label(primary) == label


def test_category_label_is_none_without_a_category():
    assert places.category_label(None) is None
    assert places.category_label("") is None


# ---- place_rows: the row ------------------------------------------------------------------------

def test_a_place_becomes_a_row_with_the_fields_of_the_contract_in_order(tmp_path):
    rows = rows_of(tmp_path, place_row(
        "p1", (-122.4194, 37.7749), "Zuni Cafe", taxonomy=FOOD, address="1658 Market St",
        locality="San Francisco", phones=["+14156247559"], websites=["http://zuni.example/"]))
    assert rows == [[-122.4194, 37.7749, 0, "Zuni Cafe", "Indian Restaurant",
                     "1658 Market St, San Francisco", "+14156247559", "http://zuni.example/"]]


def test_place_rows_are_lists_of_eight_fields(tmp_path):
    [row] = rows_of(tmp_path, place_row("p1", (-122.4194, 37.7749), "Zuni Cafe"))
    assert isinstance(row, list) and len(row) == 8


def test_the_group_comes_from_the_first_hierarchy_level_and_the_primary_category(tmp_path):
    def taxonomy(*hierarchy):
        return (hierarchy[-1], list(hierarchy))

    rows = rows_of(
        tmp_path,
        place_row("p0", (-122.41, 37.76), "Eats", taxonomy=taxonomy("food_and_drink", "cafe")),
        place_row("p1", (-122.41, 37.76), "Goods", taxonomy=taxonomy("shopping", "store")),
        place_row("p2", (-122.41, 37.76), "Gallery",
                  taxonomy=taxonomy("arts_and_entertainment", "art_gallery")),
        place_row("p3", (-122.41, 37.76), "Landmark",
                  taxonomy=taxonomy("cultural_and_historic", "historic_site")),
        place_row("p4", (-122.41, 37.76), "Church",
                  taxonomy=taxonomy("cultural_and_historic", "christian_place_of_worship")),
        place_row("p5", (-122.41, 37.76), "Park", taxonomy=taxonomy("sports_and_recreation", "park")),
        place_row("p6", (-122.41, 37.76), "Lawyer",
                  taxonomy=taxonomy("services_and_business", "lawyer")),
        place_row("p7", (-122.41, 37.76), "Unclassified", taxonomy=None),
        place_row("p8", (-122.41, 37.76), "No hierarchy", taxonomy=("cafe", None)),
    )
    assert {row[3]: row[2] for row in rows} == {
        "Eats": 0, "Goods": 1, "Gallery": 2, "Landmark": 2, "Church": 4, "Park": 3, "Lawyer": 4,
        "Unclassified": 4, "No hierarchy": 4}


def test_coordinates_are_rounded_to_6_decimals(tmp_path):
    [row] = rows_of(tmp_path, place_row("p1", (-122.41940049, 37.77490051), "Zuni Cafe"))
    assert row[:2] == [-122.4194, 37.774901]


def test_name_category_and_website_are_trimmed(tmp_path):
    [row] = rows_of(tmp_path, place_row(
        "p1", (-122.41, 37.76), "  Zuni Cafe\t", taxonomy=("cafe", ["food_and_drink", "cafe"]),
        websites=["  http://zuni.example/ "]))
    assert (row[3], row[4], row[7]) == ("Zuni Cafe", "Cafe", "http://zuni.example/")


def test_no_taxonomy_gives_no_category(tmp_path):
    [row] = rows_of(tmp_path, place_row("p1", (-122.41, 37.76), "Mystery", taxonomy=None))
    assert row[4] is None


# ---- place_rows: phone and website --------------------------------------------------------------

def test_the_first_phone_is_kept_as_overture_has_it(tmp_path):
    [row] = rows_of(tmp_path, place_row(
        "p1", (-122.41, 37.76), "Two Lines", phones=["+14156247559", "+14155550100"]))
    assert row[6] == "+14156247559"


def test_no_phone_is_null_and_so_is_an_empty_list(tmp_path):
    rows = rows_of(tmp_path,
                   place_row("p1", (-122.41, 37.76), "None", phones=None),
                   place_row("p2", (-122.41, 37.76), "Empty", phones=[]))
    assert [row[6] for row in rows] == [None, None]


def test_the_first_website_is_kept_and_no_website_is_null(tmp_path):
    rows = rows_of(tmp_path,
                   place_row("p1", (-122.41, 37.76), "Both", websites=["http://a.example/", "http://b.example/"]),
                   place_row("p2", (-122.41, 37.76), "None", websites=None),
                   place_row("p3", (-122.41, 37.76), "Empty", websites=[]))
    assert {row[3]: row[7] for row in rows} == {
        "Both": "http://a.example/", "None": None, "Empty": None}


def test_a_blank_website_is_null(tmp_path):
    """Overture has an empty string for some places (729 of the 53,211 in the city)."""
    rows = rows_of(tmp_path,
                   place_row("p1", (-122.41, 37.76), "Empty", websites=[""]),
                   place_row("p2", (-122.41, 37.76), "Spaces", websites=["   "]))
    assert [row[7] for row in rows] == [None, None]


# ---- place_rows: the address --------------------------------------------------------------------

def test_the_address_is_the_freeform_text_then_a_comma_and_the_locality(tmp_path):
    [row] = rows_of(tmp_path, place_row(
        "p1", (-122.41, 37.76), "Cafe", address="  1658 Market St ", locality=" San Francisco "))
    assert row[5] == "1658 Market St, San Francisco"


def test_an_address_without_a_locality_is_the_freeform_text_alone(tmp_path):
    rows = rows_of(tmp_path,
                   place_row("p1", (-122.41, 37.76), "None", address="1658 Market St", locality=None),
                   place_row("p2", (-122.41, 37.76), "Blank", address="1658 Market St", locality="  "))
    assert [row[5] for row in rows] == ["1658 Market St", "1658 Market St"]


def test_an_address_without_freeform_text_is_null_even_with_a_locality(tmp_path):
    rows = rows_of(tmp_path,
                   place_row("p1", (-122.41, 37.76), "None", address=None, locality="San Francisco"),
                   place_row("p2", (-122.41, 37.76), "Blank", address=" ", locality="San Francisco"),
                   place_row("p3", (-122.41, 37.76), "Empty", address="", locality=None))
    assert [row[5] for row in rows] == [None, None, None]


# ---- place_rows: which places are kept ----------------------------------------------------------

def test_only_open_places_are_kept(tmp_path):
    rows = rows_of(tmp_path,
                   place_row("p1", (-122.41, 37.76), "Open", status="open"),
                   place_row("p2", (-122.41, 37.76), "Closed", status="permanently_closed"),
                   place_row("p3", (-122.41, 37.76), "Pausing", status="temporarily_closed"),
                   place_row("p4", (-122.41, 37.76), "Unknown", status=None))
    assert named(rows) == ["Open"]


def test_confidence_must_be_at_least_0_6(tmp_path):
    rows = rows_of(tmp_path,
                   place_row("p1", (-122.41, 37.76), "Below", confidence=0.59),
                   place_row("p2", (-122.41, 37.76), "Exactly", confidence=0.6),
                   place_row("p3", (-122.41, 37.76), "Above", confidence=0.61),
                   place_row("p4", (-122.41, 37.76), "Unscored", confidence=None))
    assert sorted(named(rows)) == ["Above", "Exactly"]


def test_a_blank_name_drops_the_place(tmp_path):
    rows = rows_of(tmp_path,
                   place_row("p1", (-122.41, 37.76), "Named"),
                   place_row("p2", (-122.41, 37.76), ""),
                   place_row("p3", (-122.41, 37.76), "  \t "),
                   place_row("p4", (-122.41, 37.76), None))
    assert named(rows) == ["Named"]


def test_a_place_without_a_point_is_an_error_naming_it(tmp_path):
    con = duckdb.connect()
    con.execute("LOAD spatial")
    # one place with a point (else DuckDB would write the geometry column as a BLOB) and one without
    con.execute(
        "COPY (SELECT id, ST_GeomFromText(wkt) AS geometry, 0.9::DOUBLE AS confidence, "
        "{'primary': name} AS names, 'open' AS operating_status, "
        "{'primary': 'cafe', 'hierarchy': ['food_and_drink', 'cafe']} AS taxonomy, "
        "[{'freeform': 'x', 'locality': 'y'}] AS addresses, ['+1']::VARCHAR[] AS phones, "
        "['http://x.example/']::VARCHAR[] AS websites "
        "FROM (VALUES ('fine', 'POINT (-122.41 37.76)', 'Fine'), ('no_point', NULL, 'Lost')) "
        "AS t(id, wkt, name)) TO ? (FORMAT parquet)",
        [str(tmp_path / "bad.parquet")])
    con.close()
    with pytest.raises(ValueError, match="no_point"):
        places.place_rows(tmp_path / "bad.parquet")


def test_a_missing_file_is_an_error_naming_it(tmp_path):
    with pytest.raises(FileNotFoundError, match="nowhere.parquet"):
        places.place_rows(tmp_path / "nowhere.parquet")


# ---- place_rows: the order ----------------------------------------------------------------------

def test_rows_are_sorted_by_group_first(tmp_path):
    def with_group(place_id, name, group_first):
        return place_row(place_id, (-122.41, 37.76), name, taxonomy=("x", [group_first, "x"]))

    rows = rows_of(tmp_path,
                   with_group("p0", "A else", "education"),
                   with_group("p1", "B parks", "sports_and_recreation"),
                   with_group("p2", "C arts", "arts_and_entertainment"),
                   with_group("p3", "D shopping", "shopping"),
                   with_group("p4", "E food", "food_and_drink"))
    assert named(rows) == ["E food", "D shopping", "C arts", "B parks", "A else"]


def test_names_sort_ignoring_case(tmp_path):
    rows = rows_of(tmp_path,
                   place_row("p1", (-122.41, 37.76), "banana"),
                   place_row("p2", (-122.41, 37.76), "Cherry"),
                   place_row("p3", (-122.41, 37.76), "APPLE"),
                   place_row("p4", (-122.41, 37.76), "apple pie"))
    assert named(rows) == ["APPLE", "apple pie", "banana", "Cherry"]


def test_places_with_one_name_sort_by_lon_then_lat(tmp_path):
    rows = rows_of(tmp_path,
                   place_row("p1", (-122.40, 37.77), "Same"),
                   place_row("p2", (-122.42, 37.78), "Same"),
                   place_row("p3", (-122.40, 37.76), "Same"),
                   place_row("p4", (-122.42, 37.75), "Same"))
    assert [row[:2] for row in rows] == [
        [-122.42, 37.75], [-122.42, 37.78], [-122.4, 37.76], [-122.4, 37.77]]


def test_places_at_one_point_with_one_name_sort_by_id(tmp_path):
    rows = rows_of(tmp_path,
                   place_row("b", (-122.41, 37.76), "Same", phones=["+2"]),
                   place_row("c", (-122.41, 37.76), "Same", phones=["+3"]),
                   place_row("a", (-122.41, 37.76), "Same", phones=["+1"]))
    assert [row[6] for row in rows] == ["+1", "+2", "+3"]


def test_the_coordinates_that_sort_are_the_rounded_ones(tmp_path):
    """Two points that differ below the 6th decimal are one point to the file, so the id decides."""
    rows = rows_of(tmp_path,
                   place_row("b", (-122.4100001, 37.76), "Same", phones=["+2"]),
                   place_row("a", (-122.4100004, 37.76), "Same", phones=["+1"]))
    assert [row[6] for row in rows] == ["+1", "+2"]


def test_the_rows_do_not_depend_on_the_order_of_the_file(tmp_path):
    many = [place_row(f"p{i}", (-122.41 + (i % 5) * 0.001, 37.76 + (i % 3) * 0.001),
                      f"Place {i % 4}", taxonomy=("x", [["food_and_drink", "shopping", "x"][i % 3], "x"]))
            for i in range(30)]
    forward = rows_of(tmp_path / "a", *many)
    backward = rows_of(tmp_path / "b", *reversed(many))
    assert forward == backward
