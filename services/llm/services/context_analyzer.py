"""
Context Analyzer — semantic relationship detection between dataset columns.

Scans the full column list and finds pairs where one column is
computationally or structurally derivable from another, using a static
semantic knowledge graph. Runs at Phase 1 time (before user confirms
anything) so users know about derivative risk upfront.
"""
import re
from typing import Any, Dict, List, Tuple

from models.types import DatasetProfile

# Semantic knowledge graph.
# Key   = normalized token that appears in the DERIVATIVE column's name.
# Value = (source_tokens, relationship_type, human_description)
#
# A pair fires when:
#   - derivative_token appears in the normalized name of column D
#   - at least one source_token appears in the normalized name of column S
#   - D ≠ S and both D and S exist in the dataset
#
# Relationship types:
#   computational  — value is calculated from the source (age = year - birth_year)
#   extraction     — value is a component of the source (birth_year ⊂ date_of_birth)
#   substring      — value is a literal substring of the source (domain ⊂ email)
#   bucketing      — value is a range/band derived from the source (salary_band ← salary)

SEMANTIC_GRAPH: Dict[str, Tuple[List[str], str, str]] = {
    "age": (
        ["birth", "dob", "dateofbirth", "born"],
        "computational",
        "Age = current_year − birth_year; always re-derivable from Date of Birth",
    ),
    "birthyear": (
        ["birth", "dob", "dateofbirth"],
        "extraction",
        "Birth year is the year component of Date of Birth",
    ),
    "birthmonth": (
        ["birth", "dob", "dateofbirth"],
        "extraction",
        "Birth month is the month component of Date of Birth",
    ),
    "agegroup": (
        ["age", "birth", "dob", "dateofbirth"],
        "bucketing",
        "Age group is a bucketed range derived from Age or Date of Birth",
    ),
    "ageatjoining": (
        ["birth", "dob", "dateofbirth"],
        "computational",
        "Age at joining is derivable from Date of Birth and Date of Joining",
    ),
    "emaildomain": (
        ["email"],
        "substring",
        "Email domain is the substring after '@' in the Email column",
    ),
    "domain": (
        ["email"],
        "substring",
        "Domain is derivable as the part after '@' in Email",
    ),
    "last4": (
        ["phone", "mobile", "card", "credit", "account"],
        "substring",
        "Last-4 digits are a trailing substring of the source identifier",
    ),
    "initial": (
        ["name", "firstname", "lastname"],
        "extraction",
        "Initial is the first character of a name field",
    ),
    "nameinitial": (
        ["name", "firstname", "lastname"],
        "extraction",
        "Name initial is the first character of a name field",
    ),
    "firstinitial": (
        ["firstname", "name"],
        "extraction",
        "First initial is the first character of the first name",
    ),
    "lastinitial": (
        ["lastname", "name"],
        "extraction",
        "Last initial is the first character of the last name",
    ),
    "zipprefix": (
        ["zip", "pincode", "postal", "areacode"],
        "substring",
        "ZIP prefix is the leading digits of a full ZIP / PIN code",
    ),
    "salaryband": (
        ["salary", "income", "wage"],
        "bucketing",
        "Salary band is a bucketed range derived from Salary",
    ),
    "creditband": (
        ["credit", "creditscore"],
        "bucketing",
        "Credit band is a bucketed range derived from Credit Score",
    ),
}


def _norm(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.lower())


def analyze_context(profile: DatasetProfile) -> List[Dict[str, Any]]:
    """
    Return a list of insight dicts for column pairs with detected semantic
    relationships. Each dict has:
        column         — the derivative column name
        derived_from   — the source column name
        relationship   — computational / extraction / substring / bucketing
        note           — human-readable description of the relationship
        recommendation — what to do with the derivative column
    """
    col_norms: Dict[str, str] = {col: _norm(col) for col in profile.columns}
    insights: List[Dict[str, Any]] = []
    reported: set = set()

    for col, norm in col_norms.items():
        for deriv_token, (source_tokens, rel_type, description) in SEMANTIC_GRAPH.items():
            if deriv_token not in norm:
                continue

            # Find the first source column present in this dataset
            for src_token in source_tokens:
                matching = [
                    src_col
                    for src_col, src_norm in col_norms.items()
                    if src_token in src_norm and src_col != col
                ]
                if not matching:
                    continue

                source_col = matching[0]
                pair_key = (col, source_col)
                if pair_key in reported:
                    break
                reported.add(pair_key)

                insights.append({
                    "column": col,
                    "derived_from": source_col,
                    "relationship": rel_type,
                    "note": description,
                    "recommendation": (
                        f"'{source_col}' is present in this dataset — '{col}' carries "
                        "redundant re-identification risk. Apply the same or stronger "
                        "technique as the source column, or suppress it entirely."
                    ),
                })
                break  # one source match per derivative token is enough

    return insights
