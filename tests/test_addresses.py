"""Address normalization and agreement (docs/bundle-contract.md, "Place link checks")."""
import pytest

from addresses import addresses_agree, normalize_address


@pytest.mark.parametrize("text, expected", [
    # city, state and zip after "San Francisco" are ignored
    ("2534 MISSION ST San Francisco CA 94110", ("2534", "MISSION ST")),
    ("2534 Mission St, San Francisco, CA 94110", ("2534", "MISSION ST")),
    # upper-cased, whitespace collapsed
    ("  2534   mission   st  ", ("2534", "MISSION ST")),
    # the unit part is dropped, whatever the marker
    ("3150 18TH ST #4 San Francisco", ("3150", "18TH ST")),
    ("3150 18th St #A", ("3150", "18TH ST")),
    ("3150 18th St # 104", ("3150", "18TH ST")),
    ("2401 24th St Apt 1", ("2401", "24TH ST")),
    ("1875 Mission St Ste 103", ("1875", "MISSION ST")),
    ("2 Henry Adams St  Ste M45", ("2", "HENRY ADAMS ST")),
    ("879 Alabama St Unit A", ("879", "ALABAMA ST")),
    ("1 Main St Suite 300", ("1", "MAIN ST")),
    ("100 Mission St Fl 3", ("100", "MISSION ST")),
    ("100 Mission St 3rd Floor", ("100", "MISSION ST")),
    ("513 Valencia St Rm #8", ("513", "VALENCIA ST")),
    ("513 Valencia St Room 8", ("513", "VALENCIA ST")),
    # a bare unit after the street suffix is part of the unit too
    ("650 Alabama St 202", ("650", "ALABAMA ST")),
    ("3341 21st St A", ("3341", "21ST ST")),
    # suffixes and directions are abbreviated
    ("100 North Point Street", ("100", "N POINT ST")),
    ("850 South Van Ness Avenue", ("850", "S VAN NESS AVE")),
    ("1 Market Boulevard", ("1", "MARKET BLVD")),
    ("1 Bernal Road", ("1", "BERNAL RD")),
    ("1 Ocean Drive", ("1", "OCEAN DR")),
    ("1 Dolores Place", ("1", "DOLORES PL")),
    ("1 Bartlett Court", ("1", "BARTLETT CT")),
    ("1 Alley Lane", ("1", "ALLEY LN")),
    ("1 East Street", ("1", "E ST")),
    ("1 West Portal Avenue", ("1", "W PORTAL AVE")),
    ("1 South Street", ("1", "S ST")),
    ("2 St. Marys Ave.", ("2", "ST MARYS AVE")),
    # streets that never had a suffix stay as they are
    ("1354 Natoma", ("1354", "NATOMA")),
    ("2831 Cesar Chavez San Francisco CA 94110", ("2831", "CESAR CHAVEZ")),
    # a trailing letter on the house number is ignored
    ("1633B Valencia St", ("1633", "VALENCIA ST")),
    ("1633b Valencia St", ("1633", "VALENCIA ST")),
])
def test_normalize_address(text, expected):
    assert normalize_address(text) == expected


@pytest.mark.parametrize("text, expected", [
    # Documented limitation (scripts/addresses.py, docs/match-quality.md): the street is cut after
    # its LAST suffix word, so a word after the suffix is dropped even when it belongs to the
    # street name ...
    ("1 Park St Ter", ("1", "PARK ST")),
    ("1 Park St Ter San Francisco CA", ("1", "PARK ST")),
    # ... and a street without a suffix keeps everything after it, such as a state or a city
    # that is not spelled "San Francisco".
    ("1354 Natoma SF CA", ("1354", "NATOMA SF CA")),
])
def test_normalize_address_known_limits_pin_the_current_behavior(text, expected):
    # These are not wanted results; the test only keeps the limit from changing unnoticed.
    assert normalize_address(text) == expected


@pytest.mark.parametrize("text", [
    "", "   ", "N/A", "Valencia St", "San Francisco CA 94110", "#4 Valencia St",
    "Apt 4 Valencia St", "1633", "1633 ", "1633 #4", "1633 San Francisco",
    "A1 Valencia St",
])
def test_normalize_address_gives_none_without_a_house_number_or_street(text):
    assert normalize_address(text) is None


def test_addresses_agree_ignores_units_case_and_suffix_spelling():
    assert addresses_agree("2534 MISSION ST #4 San Francisco CA", "2534 Mission Street")
    assert addresses_agree("3150 18th St Ste 111", "3150 18th St")
    assert addresses_agree("1633B Valencia St", "1633 Valencia Street")
    assert addresses_agree("100 North Point St", "100 N Point Street")


@pytest.mark.parametrize("registry, place", [
    ("2534 Mission St", "2536 Mission St"),             # different house number
    ("2534 Mission St", "2534 Valencia St"),            # different street
    ("2534 Mission St", "2534 Mission Ave"),            # same name, different suffix
    ("2534 Mission St", None),                          # a place without an address never agrees
    ("2534 Mission St", ""),
    ("2534 Mission St", "Mission St"),                  # a place address without a number
    ("", "2534 Mission St"),                            # nor does a registry row without one
    ("N/A", "2534 Mission St"),
    ("Mission St", "Mission St"),                       # no house number on either side
    ("", ""),
])
def test_addresses_disagree(registry, place):
    assert not addresses_agree(registry, place)


def test_addresses_agree_gives_a_real_boolean():
    assert addresses_agree("1 A St", "1 A St") is True
    assert addresses_agree("1 A St", None) is False
    assert addresses_agree(None, "1 A St") is False
