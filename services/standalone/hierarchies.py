"""Fill in the generalisation steps for category values the settings do not list.

SKALD needs a step list for every value of a categorical quasi-identifier. The
settings are written before anyone has seen every value (the assistant reads ten
rows; a settings file cannot know each district's spelling), so the server, which
has the whole table, completes them here just before the run.

Optional root key in the settings, removed before SKALD sees them:

    "hierarchy_rules": {
      "parents":  {"District": "State"},      district -> its state -> the state's own steps
      "prefixes": {"date of claim": [4]}      "2024-05-****" -> "2024" -> "*"
    }

A value no rule covers goes to "OTHER" and then "*": never released by accident.
"""
import csv
from collections import defaultdict

OTHER, SEVERAL = "OTHER", "SEVERAL"


def _mask(value: str, char: str, positions: frozenset) -> str:
    """As SKALD masks: positions count from 1."""
    return "".join(char if i in positions else c for i, c in enumerate(value, 1))


def complete(config: dict, csv_path: str) -> dict[str, int]:
    """Edit `config` in place; returns how many values were added per column."""
    rules = config.pop("hierarchy_rules", None) or {}
    section = config.get(config.get("data_type") or "") or {}
    qis = (section.get("quasi_identifiers") or {}).get("categorical") or []
    columns = [q["column"] if isinstance(q, dict) else q for q in qis]
    if not columns:
        return {}
    parents, prefixes = rules.get("parents") or {}, rules.get("prefixes") or {}
    masks = {m["column"]: (m.get("masking_char") or "*", frozenset(m.get("characters_to_mask") or ()))
             for m in section.get("masking") or [] if isinstance(m, dict)}

    seen: dict[str, dict[str, set]] = {c: defaultdict(set) for c in columns}
    with open(csv_path, encoding="utf-8-sig", errors="replace", newline="") as f:
        reader = csv.reader(f)
        header = next(reader, [])
        missing = [c for c in [*columns, *parents.values()] if c not in header]
        if missing:
            raise KeyError(", ".join(sorted(set(missing))))
        wanted = [(seen[c], header.index(c), header.index(parents[c]) if c in parents else None) for c in columns]
        for row in reader:
            for found, i, p in wanted:
                if i < len(row):
                    found[row[i]].add(row[p] if p is not None and p < len(row) else None)

    known = section.setdefault("categorical_hierarchies", {})
    by_fold: dict[str, dict] = {}
    added: dict[str, int] = {}

    def steps(column: str, value: str, depth: int) -> list:
        """The value's own list, whatever its letter case; else OTHER ... *."""
        folded = by_fold.setdefault(column, {k.casefold().strip(): v for k, v in known.get(column.lower(), {}).items()})
        return folded.get(value.casefold().strip()) or [OTHER] * (depth - 1) + ["*"]

    # Parents first, so a child can continue with its parent's completed steps.
    for column in sorted(columns, key=lambda c: c in parents):
        table = known.setdefault(column.lower(), {})
        listed = next(iter(table.values()), None)
        if column in parents:
            up = known.get(parents[column].lower(), {})
            depth = 1 + len(next(iter(up.values()), ["*"]))
        elif column in prefixes:
            depth = len(prefixes[column]) + 1
        else:
            depth = len(listed) if listed else 1
        if listed is not None and len(listed) != depth:
            raise ValueError(f"The steps listed for {column} do not fit its rule.")
        count = 0
        for raw, owners in seen[column].items():
            value = _mask(raw, *masks[column]) if column in masks else raw
            if value in table:
                continue
            if column in parents:
                owner = next(iter(owners)) if len(owners) == 1 else None
                table[value] = [owner, *steps(parents[column], owner, depth - 1)] if owner \
                    else [SEVERAL] * (depth - 1) + ["*"]
            elif column in prefixes:
                table[value] = [value[:n] or OTHER for n in prefixes[column]] + ["*"]
            else:
                table[value] = list(steps(column, value, depth))
            count += 1
        table.setdefault("*", ["*"] * depth)
        if count:
            added[column] = count
    return added
