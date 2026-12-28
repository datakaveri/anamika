"""Hand-made SKALD configs for the claims table:  python3 mkconfig.py <outdir>"""
import json, os, sys
import geo

MONTHS = [f"{y}-{m:02d}" for y in (2024, 2025) for m in range(1, 13)]
states = {s: [region, "*"] for s, region, *_ in geo.STATES}
region = {s: r for s, r, *_ in geo.STATES}
dist = {d: [s, region[s], "*"] for s, d, _ in geo.districts()}
states["*"] = ["*", "*"]; dist["*"] = ["*", "*", "*"]


def base(k=10, sup=0.05):
    return {
        "suppress": ["S NO"],
        "hashing_with_salt": ["PMJAY ID", "Household ID"],
        # keep "YYYY-MM-", mask the day and the time (positions 9 to 26)
        "masking": [{"column": "date of claim", "masking_char": "*", "characters_to_mask": list(range(9, 27))}],
        "quasi_identifiers": {"numerical": [{"column": "age", "type": "int"}],
                              "categorical": [{"column": c} for c in ("State", "District", "gender")]},
        "categorical_hierarchies": {"state": states, "district": dist, "gender": {g: ["*"] for g in ("M", "F", "O", "*")}},
        "size": {"age": 2}, "k_anonymize": {"k": k}, "suppression_limit": sup, "pass": "no_bounds",
    }


out = sys.argv[1]; os.makedirs(out, exist_ok=True)
hand = base()
ldiv = base(); ldiv["l_diversity"] = {"l": 2, "sensitive_attributes": ["clinical specialty"]}
month = base()                                          # the masked month also counts towards k
month["quasi_identifiers"]["categorical"].append({"column": "date of claim"})
month["categorical_hierarchies"]["date of claim"] = {
    **{f"{m}-{'*' * n}": [m[:4], "*"] for m in MONTHS for n in (11, 18)}, "*": ["*", "*"]}
hashonly = {k: hand[k] for k in ("suppress", "hashing_with_salt", "masking")}
for name, section in {"hand": hand, "hand_ldiv": ldiv, "hand_month": month, "ids_only": hashonly}.items():
    ops = ["suppress", "hashing_with_salt", "masking"] + ([] if name == "ids_only" else ["SKALD"])
    json.dump({"operations": ops, "data_type": "tabular", "tabular": section}, open(f"{out}/{name}.json", "w"), indent=1)
