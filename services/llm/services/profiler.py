import csv
import io
from typing import List, Optional

from models.types import ColumnStats, DatasetProfile

MAX_SAMPLE_ROWS = 200


def _infer_dtype(values: List[str]) -> str:
    non_null = [v for v in values if v.strip() != ""]
    if not non_null:
        return "unknown"

    def is_int(v: str) -> bool:
        try:
            int(v)
            return True
        except ValueError:
            return False

    def is_float(v: str) -> bool:
        try:
            float(v)
            return True
        except ValueError:
            return False

    def is_bool(v: str) -> bool:
        return v.strip().lower() in {"true", "false", "yes", "no", "1", "0"}

    def is_date(v: str) -> bool:
        import re
        date_patterns = [
            r"^\d{4}-\d{2}-\d{2}$",
            r"^\d{2}/\d{2}/\d{4}$",
            r"^\d{2}-\d{2}-\d{4}$",
            r"^\d{4}/\d{2}/\d{2}$",
        ]
        return any(re.match(p, v.strip()) for p in date_patterns)

    if all(is_bool(v) for v in non_null):
        return "boolean"
    if all(is_int(v) for v in non_null):
        return "int"
    if all(is_float(v) for v in non_null):
        return "float"
    if all(is_date(v) for v in non_null):
        return "date"

    bool_count = sum(1 for v in non_null if is_bool(v))
    numeric_count = sum(1 for v in non_null if is_float(v))
    if bool_count / len(non_null) > 0.8:
        return "mixed"
    if numeric_count / len(non_null) > 0.8:
        return "mixed"

    return "string"


def profile_csv_bytes(data: bytes) -> DatasetProfile:
    text = data.decode("utf-8-sig", errors="replace")
    reader = csv.DictReader(io.StringIO(text))
    rows = []
    for i, row in enumerate(reader):
        if i >= MAX_SAMPLE_ROWS:
            break
        rows.append(row)

    total_rows = len(rows)
    sample_rows = [{k: str(v) for k, v in row.items()} for row in rows[:10]]

    columns: dict = {}
    if rows:
        for col in rows[0].keys():
            values = [str(row.get(col, "")) for row in rows]
            dtype = _infer_dtype(values)

            min_val: Optional[float] = None
            max_val: Optional[float] = None
            if dtype in {"int", "float"}:
                numeric_vals = []
                for v in values:
                    if v.strip():
                        try:
                            numeric_vals.append(float(v))
                        except ValueError:
                            pass
                if numeric_vals:
                    min_val = min(numeric_vals)
                    max_val = max(numeric_vals)

            columns[col] = ColumnStats(
                name=col,
                dtype=dtype,
                min_value=min_val,
                max_value=max_val,
            )

    return DatasetProfile(
        row_count=total_rows,
        sampled_row_count=total_rows,
        columns=columns,
        sample_rows=sample_rows,
    )
