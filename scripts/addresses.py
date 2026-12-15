"""Compare a registry address with an Overture place address.

Both are normalized to a (house number, street) pair and agree when the two pairs are equal
(docs/bundle-contract.md, "Place link checks").
"""
import re

# Words that start a unit part; everything from the first one on is dropped. '#' is split off
# its neighbours first, so "#4" and "# 4" both work.
UNIT_MARKERS = {"#", "APT", "UNIT", "STE", "SUITE", "FL", "FLOOR", "RM", "ROOM"}

# Street suffixes and directions, spelled out to abbreviated.
ABBREVIATIONS = {
    "STREET": "ST", "AVENUE": "AVE", "BOULEVARD": "BLVD", "ROAD": "RD", "DRIVE": "DR",
    "PLACE": "PL", "COURT": "CT", "LANE": "LN",
    "NORTH": "N", "SOUTH": "S", "EAST": "E", "WEST": "W",
}
SUFFIXES = {"ST", "AVE", "BLVD", "RD", "DR", "PL", "CT", "LN"}

CITY = re.compile(r"\bSAN FRANCISCO\b.*")
HOUSE_NUMBER = re.compile(r"(\d+)[A-Z]?")


def normalize_address(text):
    """(house number, street) of an address, or None when there is no house number or no street.

    "3150 18th St #4 San Francisco CA 94110" gives ("3150", "18TH ST"). The city and everything
    after it, the unit part, and a trailing letter on the house number are ignored. A bare unit
    after the street suffix ("650 Alabama St 202") is part of the unit part too.
    """
    cleaned = re.sub(r"[.,]", " ", text.upper()).replace("#", " # ")
    tokens = CITY.sub("", cleaned).split()
    number = HOUSE_NUMBER.fullmatch(tokens[0]) if tokens else None
    if number is None:
        return None
    street = tokens[1:]
    for position, token in enumerate(street):
        if token in UNIT_MARKERS:
            street = street[:position]
            break
    street = [ABBREVIATIONS.get(token, token) for token in street]
    # Whatever follows the last street suffix is a bare unit. The first word is never taken for
    # a suffix, so "ST FRANCIS WAY" keeps its leading "ST".
    # Known limit, kept on purpose: a street whose name continues after a suffix word is cut
    # there ("1 Park St Ter" becomes PARK ST), and a street with no suffix keeps every word
    # after it ("1354 Natoma SF CA" stays NATOMA SF CA). tests/test_addresses.py pins both.
    last_suffix = max((i for i, token in enumerate(street) if token in SUFFIXES and i > 0),
                      default=None)
    if last_suffix is not None:
        street = street[:last_suffix + 1]
    if not street:
        return None
    return number.group(1), " ".join(street)


def addresses_agree(registry_address, place_address):
    """True when both addresses normalize to the same house number and street.

    A missing or unparseable address on either side never agrees.
    """
    if not registry_address or not place_address:
        return False
    registry = normalize_address(registry_address)
    return registry is not None and registry == normalize_address(place_address)
