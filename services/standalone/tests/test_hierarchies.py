import pytest
from hierarchies import complete


def config(**rules):
    return {"data_type": "t", "hierarchy_rules": rules, "t": {
        "quasi_identifiers": {"categorical": [{"column": "District"}, {"column": "State"}, {"column": "when"}]},
        "masking": [{"column": "when", "masking_char": "*", "characters_to_mask": list(range(9, 27))}],
        "categorical_hierarchies": {"state": {"BIHAR": ["EAST", "*"], "GOA": ["WEST", "*"], "UTTAR PRADESH": ["NORTH", "*"]}}}}


ROWS = ["State,District,when", "BIHAR,PATNA,2024-05-30 21:22:25", "Goa,PANAJI,2025-01-02 03:04:05.123456",
        "NOWHERE,X,2024-05-01 00:00:00", "BIHAR,AURANGABAD,", "UTTAR PRADESH,AURANGABAD,2024-05-01 00:00:00"]


@pytest.fixture
def table(tmp_path):
    p = tmp_path / "d.csv"
    p.write_text("\n".join(ROWS), encoding="utf-8-sig")     # Excel's "CSV UTF-8" starts with a BOM
    return str(p)


def test_completes_from_the_data(table):
    c = config(parents={"District": "State"}, prefixes={"when": [4]})
    complete(c, table)
    h = c["t"]["categorical_hierarchies"]
    assert "hierarchy_rules" not in c
    assert h["district"]["PATNA"] == ["BIHAR", "EAST", "*"]
    assert h["district"]["PANAJI"] == ["Goa", "WEST", "*"]                      # another letter case still matches
    assert h["district"]["X"] == ["NOWHERE", "OTHER", "*"]
    assert h["district"]["AURANGABAD"] == ["SEVERAL", "SEVERAL", "*"]           # a district name in two states
    assert h["state"]["NOWHERE"] == ["OTHER", "*"]
    assert h["when"]["2024-05-" + "*" * 11] == ["2024", "*"]
    assert h["when"]["2025-01-" + "*" * 18] == ["2025", "*"]
    assert h["when"][""] == ["OTHER", "*"]
    assert {len(v) for v in h["district"].values()} == {3} and {len(v) for v in h["when"].values()} == {2}


def test_without_rules_unknown_values_become_other(table):
    c = config()
    complete(c, table)
    assert c["t"]["categorical_hierarchies"]["district"]["PATNA"] == ["*"]


def test_names_missing_columns(table):
    c = config(parents={"District": "Region"})
    with pytest.raises(KeyError, match="Region"):
        complete(c, table)
