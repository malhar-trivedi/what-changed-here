"""The pure helpers of the whole-city bundle layout (scripts/layout.py)."""
import pytest

from layout import (
    bbox_center, building_neighborhood, geometry_bbox, merge_bboxes, neighborhood_summaries,
    search_label, search_rows, slug_table, slugify, tile_feature,
)


# ---- slugify and slug_table -------------------------------------------------------------------

@pytest.mark.parametrize("name, slug", [
    ("Financial District/South Beach", "financial-district-south-beach"),
    ("Castro/Upper Market", "castro-upper-market"),
    ("  Mission ", "mission"),
    ("Bayview Hunters Point", "bayview-hunters-point"),
    ("Oceanview/Merced/Ingleside", "oceanview-merced-ingleside"),
    ("Lone Mountain/USF", "lone-mountain-usf"),
    ("--A  &  B--", "a-b"),                  # runs collapse to one dash, none at either end
    ("Zone 9", "zone-9"),                    # digits are kept
])
def test_slugify_lower_cases_and_joins_the_letters_and_digits_with_single_dashes(name, slug):
    assert slugify(name) == slug
    assert not slug.startswith("-") and not slug.endswith("-")


@pytest.mark.parametrize("name", ["", "   ", "//", "!!!"])
def test_slugify_rejects_a_name_with_no_letter_or_digit(name):
    with pytest.raises(ValueError):
        slugify(name)


def test_slug_table_maps_every_name_to_its_slug():
    assert slug_table(["Mission", "Castro/Upper Market", "Mission"]) == {
        "Mission": "mission", "Castro/Upper Market": "castro-upper-market"}


def test_two_names_with_the_same_slug_raise_an_error_naming_both():
    with pytest.raises(ValueError) as error:
        slug_table(["Castro/Upper Market", "Mission", "Castro Upper Market"])
    message = str(error.value)
    assert "Castro/Upper Market" in message and "Castro Upper Market" in message
    assert "castro-upper-market" in message


# ---- building_neighborhood --------------------------------------------------------------------

def test_the_most_common_name_wins():
    assert building_neighborhood(["Mission", "Castro/Upper Market", "Mission"]) == "Mission"


def test_a_tie_goes_to_the_name_that_sorts_first():
    assert building_neighborhood(["Mission", "Castro/Upper Market"]) == "Castro/Upper Market"
    assert building_neighborhood(["Noe Valley", "Mission", "Noe Valley", "Mission"]) == "Mission"


def test_names_are_trimmed_and_blank_names_do_not_vote():
    assert building_neighborhood([" Mission", "Mission ", "", "  ", "Castro/Upper Market",
                                  "Castro/Upper Market", "Castro/Upper Market"]) == (
        "Castro/Upper Market")
    assert building_neighborhood(["", "  ", "Mission"]) == "Mission"


@pytest.mark.parametrize("names", [[], [""], ["  ", ""]])
def test_a_building_without_any_neighborhood_name_is_an_error(names):
    with pytest.raises(ValueError):
        building_neighborhood(names)


# ---- search_label and search_rows -------------------------------------------------------------

def test_the_label_is_the_shortest_address():
    assert search_label(["3150 18th St San Francisco CA", "3150 18th St", "3150 18th Street SF"]) == (
        "3150 18th St")


def test_the_label_of_equally_short_addresses_is_the_first():
    assert search_label(["2536 MISSION ST", "2534 MISSION ST"]) == "2536 MISSION ST"


def test_an_address_without_a_unit_marker_beats_a_shorter_one_with_a_marker():
    assert search_label(["1 A St #4", "1 A St San Francisco CA"]) == "1 A St San Francisco CA"


def test_the_label_is_the_shortest_of_all_when_every_address_has_a_unit_marker():
    assert search_label(["100 Valencia St Suite 300", "100 Valencia St #4"]) == "100 Valencia St #4"


@pytest.mark.parametrize("marked", [
    "5 B St #4", "5 B St Apt 3", "5 B St UNIT 5", "5 B St Ste 100", "5 B St suite 200",
    "5 B St Fl 2", "5 B St floor 3", "5 B St Rm 4", "5 B St Room 5",
])
def test_every_unit_marker_makes_an_address_a_unit_address(marked):
    assert search_label([marked, "5 B Street San Francisco CA"]) == "5 B Street San Francisco CA"


@pytest.mark.parametrize("plain", [
    "12 Flint St", "12 Unity Ave", "12 Roomy Way", "12 Aptos Ave", "12 Floral Ave",
])
def test_a_unit_word_inside_a_longer_word_is_not_a_marker(plain):
    assert search_label([plain, "12 Other Street San Francisco CA"]) == plain


def test_the_label_ignores_blank_addresses_and_is_trimmed():
    assert search_label(["", "   ", "   12 B ST  "]) == "12 B ST"


def test_there_is_no_label_without_a_usable_address():
    assert search_label([]) is None
    assert search_label(["", "  "]) is None


def building(bid, nb, addresses, cx=-122.42, cy=37.76):
    return {"id": bid, "nb": nb, "cx": cx, "cy": cy, "addresses": addresses}


def test_search_rows_have_label_id_nb_cx_cy_and_skip_buildings_without_an_address():
    rows = search_rows([
        building("b2", "mission", ["", "2 B St"], cx=-122.41, cy=37.75),
        building("b1", "castro-upper-market", ["1 A St"]),
        building("b3", "mission", ["", " "]),
    ])
    assert rows == [
        ["1 A St", "b1", "castro-upper-market", -122.42, 37.76],
        ["2 B St", "b2", "mission", -122.41, 37.75],
    ]


def test_search_rows_are_sorted_by_label_ignoring_case_and_then_by_id():
    rows = search_rows([
        building("b4", "m", ["10 b st"]),
        building("b3", "m", ["10 B St"]),
        building("b2", "m", ["9 C St"]),
        building("b1", "m", ["100 A St"]),
        building("b0", "m", ["a St"]),
    ])
    assert [(row[0], row[1]) for row in rows] == [
        ("10 B St", "b3"), ("10 b st", "b4"), ("100 A St", "b1"), ("9 C St", "b2"), ("a St", "b0")]


# ---- geometry helpers -------------------------------------------------------------------------

POLYGON = {"type": "Polygon", "coordinates": [[
    [-122.419988, 37.760001], [-122.419788, 37.760001], [-122.419788, 37.760201],
    [-122.419988, 37.760201], [-122.419988, 37.760001]]]}
MULTIPOLYGON = {"type": "MultiPolygon", "coordinates": [
    POLYGON["coordinates"],
    [[[-122.41, 37.77], [-122.40, 37.77], [-122.40, 37.78], [-122.41, 37.77]]]]}


def test_geometry_bbox_of_a_polygon_is_west_south_east_north():
    assert geometry_bbox(POLYGON) == [-122.419988, 37.760001, -122.419788, 37.760201]


def test_geometry_bbox_of_a_multipolygon_covers_every_part():
    assert geometry_bbox(MULTIPOLYGON) == [-122.419988, 37.760001, -122.40, 37.78]


def test_merge_bboxes_bounds_all_of_them():
    assert merge_bboxes([[-122.42, 37.76, -122.41, 37.77], [-122.43, 37.75, -122.415, 37.765]]) == [
        -122.43, 37.75, -122.41, 37.77]


def test_the_centroid_is_the_center_of_the_bounding_box_rounded_to_6_decimals():
    assert bbox_center([-122.419988, 37.760001, -122.419788, 37.760201]) == (-122.419888, 37.760101)
    assert bbox_center([-122.4, 37.7, -122.3, 37.8]) == (-122.35, 37.75)
    # an odd number of micro-degrees has a middle with a 7th decimal, which is rounded away
    cx, cy = bbox_center([-122.000001, 37.000001, -122.000004, 37.000004])
    assert cx == round(cx, 6) and abs(cx - -122.0000025) <= 5e-7 + 1e-12
    assert cy == round(cy, 6) and abs(cy - 37.0000025) <= 5e-7 + 1e-12


def test_tile_feature_adds_nb_cx_cy_after_the_properties_and_keeps_the_geometry():
    properties = {"id": "b1", "n": 2, "y2014": 0, "ns": 1, "s2014": 0}
    feature = tile_feature(properties, POLYGON, "mission", -122.419888, 37.760101)
    assert feature == {
        "type": "Feature",
        "properties": {"id": "b1", "n": 2, "y2014": 0, "ns": 1, "s2014": 0, "nb": "mission",
                       "cx": -122.419888, "cy": 37.760101},
        "geometry": POLYGON,
    }
    assert list(feature["properties"]) == ["id", "n", "y2014", "ns", "s2014", "nb", "cx", "cy"]
    assert "nb" not in properties                       # the argument is left alone


# ---- neighborhood_summaries -------------------------------------------------------------------

def tenant(start=None, end=None, status="open", storefront=True):
    return {"start": start, "end": end, "status": status, "storefront": storefront}


def record(slug, name, bbox, tenants):
    return {"slug": slug, "name": name, "bbox": bbox, "tenants": tenants}


def years_of(summary):
    return {row["year"]: row for row in summary["years"]}


def test_a_summary_has_the_contract_keys_and_a_row_for_every_year():
    [summary] = neighborhood_summaries(
        [record("mission", "Mission", [-122.42, 37.76, -122.41, 37.77], [tenant(start=2016)])],
        2014, 2018)
    assert list(summary) == ["slug", "name", "bbox", "buildings", "tenants", "years"]
    assert summary["slug"] == "mission" and summary["name"] == "Mission"
    assert summary["bbox"] == [-122.42, 37.76, -122.41, 37.77]
    assert [row["year"] for row in summary["years"]] == [2014, 2015, 2016, 2017, 2018]
    assert all(list(row) == ["year", "arrivals", "departures", "storefront_arrivals",
                             "storefront_departures"] for row in summary["years"])


def test_arrivals_and_departures_count_tenants_not_buildings():
    [summary] = neighborhood_summaries([
        record("m", "Mission", [0, 0, 1, 1],
               [tenant(start=2015), tenant(start=2015, end=2016), tenant(start=2016)]),
        record("m", "Mission", [0, 0, 1, 1], [tenant(start=2015, end=2016)]),
    ], 2014, 2017)
    rows = years_of(summary)
    assert (summary["buildings"], summary["tenants"]) == (2, 4)
    assert (rows[2014]["arrivals"], rows[2014]["departures"]) == (0, 0)
    assert (rows[2015]["arrivals"], rows[2015]["departures"]) == (3, 0)
    assert (rows[2016]["arrivals"], rows[2016]["departures"]) == (1, 2)
    assert (rows[2017]["arrivals"], rows[2017]["departures"]) == (0, 0)


def test_closed_unknown_rows_count_for_neither_arrivals_nor_departures_but_are_tenants():
    [summary] = neighborhood_summaries([
        record("m", "Mission", [0, 0, 1, 1], [
            tenant(start=2015, end=None, status="closed_unknown"),
            tenant(start=2016, end=2016, status="closed_unknown"),
            tenant(start=2016, end=2017),
        ])], 2014, 2017)
    rows = years_of(summary)
    assert summary["tenants"] == 3
    assert [(year, rows[year]["arrivals"], rows[year]["departures"]) for year in range(2014, 2018)] == [
        (2014, 0, 0), (2015, 0, 0), (2016, 1, 0), (2017, 0, 1)]


def test_storefront_counts_include_only_storefront_tenants():
    [summary] = neighborhood_summaries([
        record("m", "Mission", [0, 0, 1, 1], [
            tenant(start=2015, end=2016, storefront=True),
            tenant(start=2015, end=2016, storefront=False),
            tenant(start=2015, storefront=False),
        ])], 2014, 2016)
    rows = years_of(summary)
    assert (rows[2015]["arrivals"], rows[2015]["storefront_arrivals"]) == (3, 1)
    assert (rows[2016]["departures"], rows[2016]["storefront_departures"]) == (2, 1)
    assert (rows[2014]["storefront_arrivals"], rows[2014]["storefront_departures"]) == (0, 0)


def test_years_outside_the_range_and_unknown_dates_are_not_counted():
    [summary] = neighborhood_summaries([
        record("m", "Mission", [0, 0, 1, 1], [
            tenant(start=2003, end=2010), tenant(start=None, end=None), tenant(start=2030)])],
        2014, 2016)
    assert all(row[key] == 0 for row in summary["years"] for key in list(row)[1:])
    assert summary["tenants"] == 3


def test_summaries_are_sorted_by_name_with_the_bbox_of_their_buildings():
    summaries = neighborhood_summaries([
        record("mission", "Mission", [-122.42, 37.76, -122.41, 37.77], []),
        record("castro-upper-market", "Castro/Upper Market", [-122.44, 37.75, -122.43, 37.76], []),
        record("mission", "Mission", [-122.41, 37.77, -122.40, 37.78], []),
    ], 2014, 2014)
    assert [s["name"] for s in summaries] == ["Castro/Upper Market", "Mission"]
    assert summaries[0]["bbox"] == [-122.44, 37.75, -122.43, 37.76]
    assert summaries[1]["bbox"] == [-122.42, 37.76, -122.40, 37.78]
    assert [s["buildings"] for s in summaries] == [1, 2]
