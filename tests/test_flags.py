"""The storefront flag, the place link checks and the place status (docs/bundle-contract.md,
sections "Storefront" and "Place link checks"), on small synthetic datasets."""
import duckdb
import pytest

from helpers import AS_OF, cell, center, place_row, registry_row, run_join, square_wkt

A = cell(0, 0)
AT_A = center(0, 0)


def rows(db_path, sql):
    con = duckdb.connect(str(db_path), read_only=True)
    cur = con.execute(sql)
    names = [d[0] for d in cur.description]
    result = [dict(zip(names, r)) for r in cur.fetchall()]
    con.close()
    return result


def tenants_by_id(db_path):
    return {r["uniqueid"]: r for r in rows(db_path, "SELECT * FROM tenants")}


def join_one(tmp_path, registry, places=()):
    return run_join(tmp_path, registry, {"b1": square_wkt(*A)}, places, AS_OF)


def name_score(registry_name, place_name):
    """The name score the join computes, to check that a case sits in the region it claims."""
    con = duckdb.connect()
    try:
        return con.execute("SELECT jaro_winkler_similarity(lower(?), lower(?))",
                           [registry_name, place_name]).fetchone()[0]
    finally:
        con.close()


# ---- storefront -----------------------------------------------------------------------------

# (uniqueid, registry_row arguments, expected storefront). Every row sits at the same point; the
# rows meant to be linked to a place are named after the places in STOREFRONT_PLACES.
STOREFRONT_CASES = [
    # a clean row, and one with no NAICS and no signal at all
    ("clean", dict(dba="Corner Cafe", address="2534 Mission St", naics="722511"), True),
    ("no_naics", dict(dba="Corner Cafe", address="2534 Mission St", naics=None), True),
    ("nothing_known", dict(dba=None, address=None, naics=None), True),
    # signal 1: landlord, NAICS starting with 531 (and only that)
    ("landlord", dict(naics="531120"), False),
    ("landlord_short_code", dict(naics="531"), False),
    ("landlord_padded", dict(naics=" 531120 "), False),
    ("naics_53_but_not_531", dict(naics="532111"), True),
    ("naics_531_not_at_the_start", dict(naics="453110"), True),
    # signal 2: unit-level address, each word and '#', in any case
    ("unit_hash_attached", dict(address="1 A ST #4 San Francisco CA"), False),
    ("unit_hash_spaced", dict(address="2948 20th St # 104"), False),
    ("unit_hash_in_the_middle", dict(address="1 A ST #4 Rear"), False),
    ("unit_apt", dict(address="1 A ST Apt 2 San Francisco CA"), False),
    ("unit_apt_upper", dict(address="1 A ST APT 2"), False),
    ("unit_unit", dict(address="879 Alabama St Unit A"), False),
    ("unit_ste", dict(address="1 A ST Ste 300 San Francisco CA"), False),
    ("unit_ste_upper", dict(address="1 A ST STE 300"), False),
    ("unit_suite", dict(address="1 A ST Suite 300"), False),
    ("unit_fl", dict(address="1 A ST Fl 3"), False),
    ("unit_floor", dict(address="1 A ST 3rd Floor"), False),
    ("unit_rm", dict(address="1 A ST Rm 8"), False),
    ("unit_room", dict(address="1 A ST Room 8"), False),
    ("unit_word_before_a_period", dict(address="1 A ST Apt. 2"), False),
    # the words must be whole words
    ("whole_word_aptos", dict(address="1 Aptos St"), True),
    ("whole_word_unity", dict(address="1 Unity Ave"), True),
    ("whole_word_stevenson", dict(address="1 Stevenson St"), True),
    ("whole_word_flower", dict(address="1 Flower St"), True),
    ("whole_word_roomba", dict(address="1 Roomba Way"), True),
    ("plain_street_address", dict(address="3150 18th St"), True),
    # signal 3: the registry dba_name, trimmed, begins with a digit
    ("name_building", dict(dba="2200 Bryant St Bldg"), False),
    ("name_building_padded", dict(dba="  2200 Bryant St Bldg"), False),
    ("name_digit_inside", dict(dba="Studio 54"), True),
    ("name_digit_only_in_the_owner", dict(dba="N/A", owner="1st Street Holdings"), True),
    # a non-blank business_corridor overrides each signal; a blank one does not
    ("corridor_landlord", dict(naics="531120", corridor="Mission Street"), True),
    ("corridor_unit", dict(address="1 A ST #4", corridor="24th St"), True),
    ("corridor_name", dict(dba="2200 Bryant St Bldg", corridor="Valencia Street"), True),
    ("corridor_all_signals", dict(dba="1 Bldg", address="1 A ST Ste 3", naics="531120",
                                  corridor="Mission Street"), True),
    ("corridor_blank", dict(naics="531120", corridor="   "), False),
    ("corridor_missing", dict(naics="531120", corridor=None), False),
    # a row linked to an Overture place overrides each signal
    ("linked_landlord", dict(dba="Foreign Cinema", naics="531120"), True),
    ("linked_unit", dict(dba="Laszlo", address="1 A ST #4 San Francisco CA"), True),
    ("linked_name", dict(dba="99 Cantina"), True),
    # a link that the place check drops (score under 0.95 and addresses that disagree) does not
    ("dropped_link_landlord", dict(dba="Tartine Bakery", address="1 A ST", naics="531120"), False),
]
STOREFRONT_PLACES = [
    place_row("p_foreign", AT_A, "Foreign Cinema"),
    place_row("p_laszlo", AT_A, "Laszlo"),
    place_row("p_bryant", AT_A, "99 Cantina"),
    place_row("p_tartine", AT_A, "Tartine", address="999 Elsewhere St"),
]


@pytest.fixture(scope="module")
def storefront_tenants(tmp_path_factory):
    registry = [registry_row(uid, AT_A, **args) for uid, args, _ in STOREFRONT_CASES]
    db = join_one(tmp_path_factory.mktemp("storefront"), registry, STOREFRONT_PLACES)
    return db, tenants_by_id(db)


@pytest.mark.parametrize("uniqueid, expected",
                         [(uid, expected) for uid, _, expected in STOREFRONT_CASES],
                         ids=[case[0] for case in STOREFRONT_CASES])
def test_storefront_follows_the_signals_and_overrides(storefront_tenants, uniqueid, expected):
    _, tenants = storefront_tenants
    assert tenants[uniqueid]["storefront"] is expected


def test_the_storefront_cases_link_exactly_the_rows_meant_to_be_linked(storefront_tenants):
    _, tenants = storefront_tenants
    assert {uid for uid, t in tenants.items() if t["place_gers_id"]} == {
        "linked_landlord", "linked_unit", "linked_name"}


def test_every_signal_alone_makes_a_row_a_non_storefront(storefront_tenants):
    """The three signal families are all covered by single-signal rows (no corridor, no link)."""
    _, tenants = storefront_tenants
    false_ids = {uid for uid, t in tenants.items() if not t["storefront"]}
    assert {"landlord", "unit_hash_attached", "unit_apt", "unit_ste", "name_building"} <= false_ids


def test_storefront_is_a_boolean_that_is_never_null(storefront_tenants):
    db, tenants = storefront_tenants
    assert all(t["storefront"] in (True, False) for t in tenants.values())
    [column] = rows(db, "SELECT type, \"notnull\" FROM pragma_table_info('tenants') "
                        "WHERE name = 'storefront'")
    assert column == {"type": "BOOLEAN", "notnull": True}


# ---- place link checks ----------------------------------------------------------------------

def link_one(tmp_path, registry_name, place_name, registry_address, place_address,
             place_status="open", **registry_kwargs):
    """One open registry row next to one place; returns (reg_place rows, the tenant)."""
    registry = [registry_row("r1", AT_A, dba=registry_name, address=registry_address,
                             **registry_kwargs)]
    places = [place_row("p1", AT_A, place_name, category="bakery", status=place_status,
                        address=place_address)]
    db = join_one(tmp_path, registry, places)
    return rows(db, "SELECT * FROM reg_place"), tenants_by_id(db)["r1"]


@pytest.mark.parametrize("place_address, agrees", [
    ("999 Elsewhere St", False),
    (None, False),
    ("100 Valencia Street", True),
])
def test_a_score_of_at_least_0_95_is_linked_whether_or_not_the_addresses_agree(
        tmp_path, place_address, agrees):
    assert name_score("Cafe Bello", "Cafe Bella") == pytest.approx(0.96)
    links, tenant = link_one(tmp_path, "Cafe Bello", "Cafe Bella", "100 Valencia St", place_address)
    [link] = links
    assert (link["place_gers_id"], link["address_agrees"]) == ("p1", agrees)
    assert (tenant["place_gers_id"], tenant["category"]) == ("p1", "bakery")


def test_a_score_between_0_85_and_0_95_is_linked_when_the_addresses_agree(tmp_path):
    assert 0.85 < name_score("Tartine Bakery", "Tartine") < 0.95
    links, tenant = link_one(tmp_path, "Tartine Bakery", "Tartine",
                             "2534 MISSION ST #4 San Francisco CA", "2534 Mission Street")
    [link] = links
    assert (link["place_gers_id"], link["address_agrees"]) == ("p1", True)
    assert link["score"] == pytest.approx(name_score("Tartine Bakery", "Tartine"))
    assert (tenant["place_gers_id"], tenant["category"]) == ("p1", "bakery")


@pytest.mark.parametrize("registry_address, place_address", [
    ("2534 Mission St", "2536 Mission St"),     # a different house number
    ("2534 Mission St", "2534 Valencia St"),    # a different street
    ("2534 Mission St", None),                  # a place without an address never agrees
    ("2534 Mission St", ""),
    ("N/A", "2534 Mission St"),                 # a registry row without a usable address neither
])
def test_a_score_between_0_85_and_0_95_is_dropped_when_the_addresses_disagree(
        tmp_path, registry_address, place_address):
    assert 0.85 < name_score("Tartine Bakery", "Tartine") < 0.95
    links, tenant = link_one(tmp_path, "Tartine Bakery", "Tartine", registry_address,
                             place_address, lic="BAKERY")
    assert links == []
    # as if the row had never matched a place: no place, no place-derived category or status,
    # and the type falls through to the next source
    assert tenant["place_gers_id"] is None
    assert tenant["category"] is None
    assert tenant["place_status"] is None
    assert tenant["type"] == "Bakery"
    assert tenant["building_gers_id"] == "b1"


@pytest.mark.parametrize("registry_address, place_address, linked", [
    ("901 Valencia St", "901 Valencia St", True),
    ("901 Valencia St", "905 Valencia St", False),
])
def test_a_score_of_exactly_0_85_counts_as_at_least_0_85(
        tmp_path, registry_address, place_address, linked):
    assert name_score("Mixt Greens/Mixt", "MIXT") == 0.85
    links, tenant = link_one(tmp_path, "Mixt Greens/Mixt", "MIXT", registry_address, place_address)
    assert [link["place_gers_id"] for link in links] == (["p1"] if linked else [])
    assert tenant["place_gers_id"] == ("p1" if linked else None)


def test_a_score_just_under_0_85_is_dropped_even_when_the_addresses_agree(tmp_path):
    score = name_score("Mixt Greens/Mixt", "MIXT SF")
    assert 0.84 < score < 0.85
    links, tenant = link_one(tmp_path, "Mixt Greens/Mixt", "MIXT SF", "901 Valencia St",
                             "901 Valencia St")
    assert links == []
    assert tenant["place_gers_id"] is None
    assert tenant["building_gers_id"] == "b1"


def test_a_dropped_link_does_not_hide_a_lower_scoring_place_that_passes_the_check(tmp_path):
    assert 0.85 < name_score("Tartine Bakery", "Tartine") < name_score(
        "Tartine Bakery", "Tartine Bakeshop") < 0.95
    registry = [registry_row("r1", AT_A, dba="Tartine Bakery", address="2534 Mission St")]
    places = [
        place_row("p_higher", AT_A, "Tartine Bakeshop", address="999 Elsewhere St"),
        place_row("p_lower", AT_A, "Tartine", address="2534 Mission Street"),
    ]
    db = join_one(tmp_path, registry, places)
    assert [r["place_gers_id"] for r in rows(db, "SELECT * FROM reg_place")] == ["p_lower"]
    assert tenants_by_id(db)["r1"]["place_gers_id"] == "p_lower"


def test_the_checks_change_neither_the_rows_nor_their_buildings(tmp_path):
    registry = [registry_row("kept", AT_A, dba="Cafe Bello"),
                registry_row("dropped", AT_A, dba="Tartine Bakery")]
    places = [place_row("p1", AT_A, "Cafe Bella", address="999 Elsewhere St"),
              place_row("p2", AT_A, "Tartine", address="999 Elsewhere St")]
    db = join_one(tmp_path, registry, places)
    tenants = tenants_by_id(db)
    assert {uid: (t["building_gers_id"], t["place_gers_id"]) for uid, t in tenants.items()} == {
        "kept": ("b1", "p1"), "dropped": ("b1", None)}


# ---- place status ---------------------------------------------------------------------------

@pytest.mark.parametrize("operating_status, expected", [
    ("open", "open"),
    ("permanently_closed", "permanently_closed"),
    # Overture's schema has more values; the contract allows only the two above, else null, and
    # the app would reject a whole timelines file over any other value
    ("temporarily_closed", None),
    ("something_new", None),
    (None, None),
])
def test_place_status_carries_the_operating_status_of_the_linked_place(
        tmp_path, operating_status, expected):
    _, tenant = link_one(tmp_path, "Foreign Cinema", "Foreign Cinema", "2534 Mission St", "x",
                         place_status=operating_status)
    assert tenant["place_gers_id"] == "p1"
    assert tenant["place_status"] == expected


def test_place_status_is_null_without_a_link(tmp_path):
    registry = [
        registry_row("unlinked", AT_A, dba="Nothing Like It"),
        registry_row("closed", AT_A, dba="Foreign Cinema", start="2010-01-01", end="2019-01-01"),
    ]
    places = [place_row("p1", AT_A, "Foreign Cinema", status="permanently_closed")]
    tenants = tenants_by_id(join_one(tmp_path, registry, places))
    assert tenants["unlinked"]["place_status"] is None
    assert tenants["closed"]["place_status"] is None      # closed rows are never linked
